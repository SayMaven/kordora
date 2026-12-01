use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{KordoraError, KordoraResult};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsFetchResult {
    pub source: String,
    pub synced_lrc: Option<String>,
    pub plain_lyrics: Option<String>,
    pub matched_title: Option<String>,
    pub matched_artist: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsCandidate {
    pub source: String,
    pub track_name: Option<String>,
    pub artist_name: Option<String>,
    pub album_name: Option<String>,
    pub duration: Option<f64>,
    pub synced_lrc: Option<String>,
    pub plain_lyrics: Option<String>,
}

#[derive(Debug, Clone)]
struct ProviderItem {
    source: String,
    track_name: Option<String>,
    artist_name: Option<String>,
    album_name: Option<String>,
    duration: Option<f64>,
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrclibItem {
    track_name: Option<String>,
    artist_name: Option<String>,
    album_name: Option<String>,
    duration: Option<f64>,
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
}

impl From<LrclibItem> for ProviderItem {
    fn from(item: LrclibItem) -> Self {
        Self {
            source: "lrclib".to_string(),
            track_name: item.track_name,
            artist_name: item.artist_name,
            album_name: item.album_name,
            duration: item.duration,
            synced_lyrics: item.synced_lyrics,
            plain_lyrics: item.plain_lyrics,
        }
    }
}

pub fn clean_title_for_search(title: &str) -> String {
    let mut cleaned = title.to_string();
    for ch in ['「', '」', '『', '』', '【', '】', '"', '“', '”', '｜', '|', '/'] {
        cleaned = cleaned.replace(ch, " ");
    }

    // Remove bracketed noise like (Official Video) or [MV]
    let mut out = String::with_capacity(cleaned.len());
    let mut paren_depth = 0_u32;
    let mut bracket_depth = 0_u32;
    for ch in cleaned.chars() {
        match ch {
            '(' | '（' => paren_depth += 1,
            ')' | '）' => paren_depth = paren_depth.saturating_sub(1),
            '[' => bracket_depth += 1,
            ']' => bracket_depth = bracket_depth.saturating_sub(1),
            _ if paren_depth == 0 && bracket_depth == 0 => out.push(ch),
            _ => {}
        }
    }

    // Strip common unbracketed YouTube noise tokens
    let noise = [
        "official music video",
        "official video",
        "music video",
        "lyric video",
        "full ver.",
        "full ver",
        "short ver.",
        "short ver",
        "official",
        "mv",
        "pv",
    ];
    let mut lower_clean = out;
    for phrase in noise {
        let lower = lower_clean.to_lowercase();
        if let Some(pos) = lower.find(phrase) {
            let before_ok = pos == 0 || !lower_clean[..pos].chars().next_back().unwrap_or(' ').is_alphanumeric();
            let end = pos + phrase.len();
            let after_ok = end >= lower_clean.len() || !lower_clean[end..].chars().next().unwrap_or(' ').is_alphanumeric();
            if before_ok && after_ok {
                lower_clean.replace_range(pos..end, " ");
            }
        }
    }

    lower_clean
        .replace(" - ", " ")
        .replace(" – ", " ")
        .replace(" — ", " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn clean_search_query(title: &str, artist: &str) -> String {
    let title_clean = clean_title_for_search(title);
    let artist_clean = artist.trim();
    if artist_clean.is_empty()
        || artist_clean.eq_ignore_ascii_case("YouTube")
        || title_clean.to_lowercase().contains(&artist_clean.to_lowercase())
    {
        title_clean
    } else {
        format!("{artist_clean} {title_clean}")
    }
}

fn find_local_lrc(audio_path: &str) -> Option<String> {
    if audio_path.trim().is_empty() {
        return None;
    }
    let path = Path::new(audio_path);
    let sidecar = path.with_extension("lrc");
    if sidecar.is_file() {
        return std::fs::read_to_string(sidecar).ok();
    }
    if let Some(dir) = path.parent() {
        let fallback = dir.join("lyrics.lrc");
        if fallback.is_file() {
            return std::fs::read_to_string(fallback).ok();
        }
    }
    None
}

fn normalize_for_match(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_whitespace() && !matches!(c, '-' | '–' | '—' | '\'' | '"' | '「' | '」' | '(' | ')'))
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn score_provider_item(
    item: &ProviderItem,
    target_title: &str,
    target_artist: &str,
    target_duration_sec: f64,
) -> f64 {
    let has_synced = item
        .synced_lyrics
        .as_ref()
        .is_some_and(|s| !s.trim().is_empty());
    let has_plain = item
        .plain_lyrics
        .as_ref()
        .is_some_and(|s| !s.trim().is_empty());
    if !has_synced && !has_plain {
        return -1000.0;
    }

    let mut s = if has_synced { 60.0 } else { 15.0 };

    let norm_target_title = normalize_for_match(&clean_title_for_search(target_title));
    let norm_item_title = item
        .track_name
        .as_deref()
        .map(normalize_for_match)
        .unwrap_or_default();

    if !norm_target_title.is_empty() && !norm_item_title.is_empty() {
        if norm_item_title == norm_target_title {
            s += 120.0;
        } else if norm_item_title.contains(&norm_target_title)
            || norm_target_title.contains(&norm_item_title)
        {
            s += 75.0;
        } else {
            s -= 80.0;
        }
    }

    let norm_target_artist = normalize_for_match(target_artist);
    let norm_item_artist = item
        .artist_name
        .as_deref()
        .map(normalize_for_match)
        .unwrap_or_default();
    if !norm_target_artist.is_empty()
        && norm_target_artist != "youtube"
        && !norm_item_artist.is_empty()
    {
        if norm_item_artist == norm_target_artist {
            s += 90.0;
        } else if norm_item_artist.contains(&norm_target_artist)
            || norm_target_artist.contains(&norm_item_artist)
        {
            s += 60.0;
        } else {
            s -= 70.0;
        }
    }

    if target_duration_sec > 0.0
        && let Some(dur) = item.duration
    {
        let diff = (dur - target_duration_sec).abs();
        s -= diff.min(60.0) * 0.8;
    }
    s
}

fn rank_provider_matches(
    items: Vec<ProviderItem>,
    target_title: &str,
    target_artist: &str,
    target_duration_sec: f64,
) -> Vec<ProviderItem> {
    let mut scored: Vec<(f64, ProviderItem)> = items
        .into_iter()
        .filter(|item| {
            item.synced_lyrics.as_ref().is_some_and(|s| !s.trim().is_empty())
                || item.plain_lyrics.as_ref().is_some_and(|s| !s.trim().is_empty())
        })
        .map(|item| {
            let sc = score_provider_item(&item, target_title, target_artist, target_duration_sec);
            (sc, item)
        })
        .collect();

    scored.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    scored.into_iter().map(|(_, item)| item).collect()
}

fn pick_best_provider_match(
    items: Vec<ProviderItem>,
    target_title: &str,
    target_artist: &str,
    target_duration_sec: f64,
) -> Option<ProviderItem> {
    rank_provider_matches(items, target_title, target_artist, target_duration_sec)
        .into_iter()
        .next()
}

fn build_http_client() -> KordoraResult<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Kordora/0.0.0")
        .timeout(Duration::from_secs(7))
        .build()
        .map_err(|e| KordoraError::InvalidInput(format!("HTTP client error: {e}")))
}

fn has_lrc_timestamps(text: &str) -> bool {
    text.lines().any(|line| {
        let trimmed = line.trim_start();
        trimmed.starts_with('[') && trimmed.len() > 6 && trimmed.chars().nth(1).is_some_and(|c| c.is_ascii_digit())
    })
}

async fn query_lrclib_params(client: &reqwest::Client, params: &[(&str, &str)]) -> KordoraResult<Vec<ProviderItem>> {
    let resp = client
        .get("https://lrclib.net/api/search")
        .query(params)
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menghubungi LRCLIB: {e}")))?;

    if !resp.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "LRCLIB mengembalikan status {}",
            resp.status()
        )));
    }

    let items = resp
        .json::<Vec<LrclibItem>>()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal parse respons LRCLIB: {e}")))?;
    Ok(items.into_iter().map(ProviderItem::from).collect())
}

async fn query_lrclib_with_fallback(
    track_name: &str,
    artist_name: &str,
) -> KordoraResult<Vec<ProviderItem>> {
    let client = build_http_client()?;
    let track = track_name.trim();
    let artist = artist_name.trim();

    if !track.is_empty() && !artist.is_empty() && !artist.eq_ignore_ascii_case("YouTube") {
        let structured = query_lrclib_params(&client, &[("track_name", track), ("artist_name", artist)]).await?;
        if !structured.is_empty() {
            return Ok(structured);
        }
        let combined = format!("{artist} {track}");
        let by_q = query_lrclib_params(&client, &[("q", combined.as_str())]).await?;
        if !by_q.is_empty() {
            return Ok(by_q);
        }
    }

    if !track.is_empty() {
        let by_track = query_lrclib_params(&client, &[("track_name", track)]).await?;
        if !by_track.is_empty() {
            return Ok(by_track);
        }
        return query_lrclib_params(&client, &[("q", track)]).await;
    }

    if !artist.is_empty() {
        let by_artist = query_lrclib_params(&client, &[("artist_name", artist)]).await?;
        if !by_artist.is_empty() {
            return Ok(by_artist);
        }
        return query_lrclib_params(&client, &[("q", artist)]).await;
    }

    Ok(Vec::new())
}

async fn query_netease_candidates(
    track_name: &str,
    artist_name: &str,
) -> KordoraResult<Vec<ProviderItem>> {
    let query = [artist_name.trim(), track_name.trim()]
        .into_iter()
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("YouTube"))
        .collect::<Vec<_>>()
        .join(" ");
    if query.is_empty() {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let resp = client
        .post("https://music.163.com/api/cloudsearch/pc")
        .header("Referer", "https://music.163.com/")
        .form(&[("s", query.as_str()), ("type", "1"), ("limit", "4")])
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("NetEase error: {e}")))?;

    if !resp.status().is_success() {
        return Ok(Vec::new());
    }

    let json: Value = resp.json().await.unwrap_or(Value::Null);
    let Some(songs) = json.pointer("/result/songs").and_then(|v| v.as_array()) else {
        return Ok(Vec::new());
    };

    let mut out = Vec::new();
    for song in songs.iter().take(4) {
        let Some(id) = song.get("id").and_then(|v| v.as_i64()) else {
            continue;
        };
        let name = song.get("name").and_then(|v| v.as_str()).map(str::to_string);
        let artist = song
            .get("ar")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .filter(|s| !s.is_empty());
        let album = song
            .pointer("/al/name")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let duration = song
            .get("dt")
            .and_then(|v| v.as_f64())
            .map(|ms| ms / 1000.0);

        let lyric_url = format!("https://music.163.com/api/song/lyric?id={id}&lv=1&kv=1&tv=-1");
        if let Ok(lrc_resp) = client
            .get(&lyric_url)
            .header("Referer", "https://music.163.com/")
            .send()
            .await
            && lrc_resp.status().is_success()
            && let Ok(lrc_json) = lrc_resp.json::<Value>().await
            && let Some(raw_lrc) = lrc_json.pointer("/lrc/lyric").and_then(|v| v.as_str())
        {
            let trimmed = raw_lrc.trim();
            if trimmed.is_empty() {
                continue;
            }
            let synced = has_lrc_timestamps(trimmed);
            out.push(ProviderItem {
                source: "netease".to_string(),
                track_name: name,
                artist_name: artist,
                album_name: album,
                duration,
                synced_lyrics: if synced { Some(trimmed.to_string()) } else { None },
                plain_lyrics: if !synced { Some(trimmed.to_string()) } else { None },
            });
        }
    }

    Ok(out)
}

fn is_generic_artist(artist: &str) -> bool {
    let trimmed = artist.trim();
    trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("YouTube")
        || trimmed.eq_ignore_ascii_case("Audio Lokal")
        || trimmed.eq_ignore_ascii_case("Menunggu AI Sidecar")
        || trimmed.eq_ignore_ascii_case("Unknown")
        || trimmed.eq_ignore_ascii_case("Unknown Artist")
}

async fn normalize_via_musicbrainz(
    track_name: &str,
    artist_name: &str,
    duration_ms: i64,
) -> Option<(String, String)> {
    let track = track_name.trim();
    if track.is_empty() {
        return None;
    }
    let has_real_artist = !is_generic_artist(artist_name);
    let mb_query = if has_real_artist {
        format!(
            "recording:\"{}\" AND artist:\"{}\"",
            track.replace('"', ""),
            artist_name.trim().replace('"', "")
        )
    } else {
        format!("recording:\"{}\"", track.replace('"', ""))
    };

    let client = build_http_client().ok()?;
    let resp = client
        .get("https://musicbrainz.org/ws/2/recording/")
        .query(&[("query", mb_query.as_str()), ("fmt", "json"), ("limit", "5")])
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }

    let json: Value = resp.json().await.ok()?;
    let recordings = json.get("recordings").and_then(|v| v.as_array())?;

    let mut best: Option<(i64, String, String)> = None;
    for rec in recordings {
        let score = rec.get("score").and_then(|v| v.as_i64()).unwrap_or(0);
        if score < 85 {
            continue;
        }
        let Some(rec_title) = rec
            .get("title")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };
        let Some(rec_artist) = rec
            .get("artist-credit")
            .and_then(|v| v.as_array())
            .and_then(|arr| arr.first())
            .and_then(|ac| ac.get("name"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        else {
            continue;
        };

        let mut rank = score;
        if duration_ms > 0
            && let Some(mb_len) = rec.get("length").and_then(|v| v.as_i64())
        {
            let diff_sec = (mb_len - duration_ms).abs() / 1000;
            if diff_sec <= 5 {
                rank += 20;
            } else if diff_sec <= 15 {
                rank += 10;
            } else if diff_sec > 30 {
                rank -= 25;
            }
        }

        if best.as_ref().is_none_or(|b| rank > b.0) {
            best = Some((rank, rec_title.to_string(), rec_artist.to_string()));
        }
    }

    best.map(|(_, t, a)| (t, a))
}

async fn query_qq_candidates(
    track_name: &str,
    artist_name: &str,
) -> KordoraResult<Vec<ProviderItem>> {
    let query = [artist_name.trim(), track_name.trim()]
        .into_iter()
        .filter(|s| !is_generic_artist(s))
        .collect::<Vec<_>>()
        .join(" ");
    if query.is_empty() {
        return Ok(Vec::new());
    }

    let payload = serde_json::json!({
        "comm": { "ct": "19", "cv": "1859", "uin": "0" },
        "req": {
            "method": "DoSearchForQQMusicDesktop",
            "module": "music.search.SearchCgiService",
            "param": {
                "grp": 1,
                "num_per_page": 4,
                "page_num": 1,
                "query": query,
                "search_type": 0,
            }
        }
    });

    let client = build_http_client()?;
    let resp = client
        .post("https://u.y.qq.com/cgi-bin/musicu.fcg")
        .header("Referer", "https://y.qq.com/")
        .json(&payload)
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("QQ Music error: {e}")))?;

    if !resp.status().is_success() {
        return Ok(Vec::new());
    }

    let json: Value = resp.json().await.unwrap_or(Value::Null);
    let Some(songs) = json
        .pointer("/req/data/body/song/list")
        .and_then(|v| v.as_array())
    else {
        return Ok(Vec::new());
    };

    let mut out = Vec::new();
    for song in songs.iter().take(4) {
        let Some(songmid) = song.get("mid").and_then(|v| v.as_str()) else {
            continue;
        };
        let name = song.get("name").and_then(|v| v.as_str()).map(str::to_string);
        let artist = song
            .get("singer")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                    .collect::<Vec<_>>()
                    .join(", ")
            })
            .filter(|s| !s.is_empty());
        let album = song
            .pointer("/album/name")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let duration = song.get("interval").and_then(|v| v.as_f64());

        if let Ok(lrc_resp) = client
            .get("https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg")
            .header("Referer", "https://y.qq.com/")
            .query(&[("songmid", songmid), ("format", "json"), ("nobase64", "1")])
            .send()
            .await
            && lrc_resp.status().is_success()
            && let Ok(lrc_json) = lrc_resp.json::<Value>().await
            && let Some(raw_lrc) = lrc_json.get("lyric").and_then(|v| v.as_str())
        {
            let cleaned = raw_lrc
                .replace("&apos;", "'")
                .replace("&quot;", "\"")
                .replace("&amp;", "&")
                .trim()
                .to_string();
            if cleaned.is_empty() {
                continue;
            }
            let synced = has_lrc_timestamps(&cleaned);
            let (synced_lyrics, plain_lyrics) = if synced {
                (Some(cleaned), None)
            } else {
                (None, Some(cleaned))
            };
            out.push(ProviderItem {
                source: "qq_music".to_string(),
                track_name: name,
                artist_name: artist,
                album_name: album,
                duration,
                synced_lyrics,
                plain_lyrics,
            });
        }
    }

    Ok(out)
}

async fn gather_multi_provider_candidates(
    track_name: &str,
    artist_name: &str,
) -> Vec<ProviderItem> {
    let t1 = track_name.to_string();
    let a1 = artist_name.to_string();
    let h_lrclib = tauri::async_runtime::spawn(async move {
        query_lrclib_with_fallback(&t1, &a1).await.unwrap_or_default()
    });

    let t2 = track_name.to_string();
    let a2 = artist_name.to_string();
    let h_netease = tauri::async_runtime::spawn(async move {
        query_netease_candidates(&t2, &a2).await.unwrap_or_default()
    });

    let t3 = track_name.to_string();
    let a3 = artist_name.to_string();
    let h_qq = tauri::async_runtime::spawn(async move {
        query_qq_candidates(&t3, &a3).await.unwrap_or_default()
    });

    let mut all = Vec::new();
    if let Ok(mut v) = h_lrclib.await {
        all.append(&mut v);
    }
    if let Ok(mut v) = h_netease.await {
        all.append(&mut v);
    }
    if let Ok(mut v) = h_qq.await {
        all.append(&mut v);
    }
    all
}

pub async fn search_lyrics_candidates(
    track_name: &str,
    artist_name: &str,
    duration_ms: i64,
) -> KordoraResult<Vec<LyricsCandidate>> {
    let track_clean = clean_title_for_search(track_name);
    let artist_clean = artist_name.trim();
    if track_clean.is_empty() && artist_clean.is_empty() {
        return Err(KordoraError::InvalidInput(
            "Isi minimal judul lagu atau nama artis untuk mencari lirik".to_string(),
        ));
    }

    let (eff_track, eff_artist) = if is_generic_artist(artist_clean) {
        normalize_via_musicbrainz(&track_clean, artist_clean, duration_ms)
            .await
            .unwrap_or_else(|| (track_clean.clone(), artist_clean.to_string()))
    } else {
        (track_clean.clone(), artist_clean.to_string())
    };

    let mut items = gather_multi_provider_candidates(&eff_track, &eff_artist).await;
    if items.is_empty()
        && !is_generic_artist(artist_clean)
        && let Some((mb_track, mb_artist)) =
            normalize_via_musicbrainz(&track_clean, artist_clean, duration_ms).await
    {
        items = gather_multi_provider_candidates(&mb_track, &mb_artist).await;
    }

    let target_sec = if duration_ms > 0 {
        duration_ms as f64 / 1000.0
    } else {
        0.0
    };

    let ranked = rank_provider_matches(items, &track_clean, artist_clean, target_sec);
    Ok(ranked
        .into_iter()
        .take(15)
        .map(|item| LyricsCandidate {
            source: item.source,
            track_name: item.track_name,
            artist_name: item.artist_name,
            album_name: item.album_name,
            duration: item.duration,
            synced_lrc: item.synced_lyrics.filter(|s| !s.trim().is_empty()),
            plain_lyrics: item.plain_lyrics.filter(|s| !s.trim().is_empty()),
        })
        .collect())
}

pub async fn fetch_lyrics_waterfall(
    title: &str,
    artist: &str,
    audio_path: &str,
    duration_ms: i64,
) -> KordoraResult<LyricsFetchResult> {
    // Tier 1.1: Local .lrc file alongside audio
    if let Some(local_lrc) = find_local_lrc(audio_path) {
        return Ok(LyricsFetchResult {
            source: "local_lrc".to_string(),
            synced_lrc: Some(local_lrc),
            plain_lyrics: None,
            matched_title: Some(title.to_string()),
            matched_artist: Some(artist.to_string()),
        });
    }

    // Tier 1.2 + Tier 2 Multi-Provider Waterfall: LRCLIB + NetEase + QQ Music
    let title_clean = clean_title_for_search(title);
    let query = clean_search_query(title, artist);
    if query.is_empty() {
        return Err(KordoraError::InvalidInput(
            "Judul lagu kosong untuk pencarian lirik".to_string(),
        ));
    }

    let (eff_title, eff_artist) = if is_generic_artist(artist) {
        normalize_via_musicbrainz(&title_clean, artist, duration_ms)
            .await
            .unwrap_or_else(|| (title_clean.clone(), artist.to_string()))
    } else {
        (title_clean.clone(), artist.to_string())
    };

    let mut items = gather_multi_provider_candidates(&eff_title, &eff_artist).await;
    if items.is_empty()
        && !is_generic_artist(artist)
        && let Some((mb_title, mb_artist)) =
            normalize_via_musicbrainz(&title_clean, artist, duration_ms).await
    {
        items = gather_multi_provider_candidates(&mb_title, &mb_artist).await;
    }

    let target_sec = if duration_ms > 0 {
        duration_ms as f64 / 1000.0
    } else {
        0.0
    };

    let best = pick_best_provider_match(items, title, artist, target_sec).ok_or_else(|| {
        KordoraError::NotFound(format!(
            "Lirik untuk '{query}' tidak ditemukan di LRCLIB, NetEase, maupun QQ Music"
        ))
    })?;

    Ok(LyricsFetchResult {
        source: best.source,
        synced_lrc: best.synced_lyrics.filter(|s| !s.trim().is_empty()),
        plain_lyrics: best.plain_lyrics.filter(|s| !s.trim().is_empty()),
        matched_title: best.track_name,
        matched_artist: best.artist_name,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cleans_youtube_titles_for_lrclib_search() {
        assert_eq!(
            clean_search_query("高橋優 「福笑い」", "高橋優"),
            "高橋優 福笑い"
        );
        assert_eq!(
            clean_search_query("Fukuwarai (Official Music Video) [HD]", "Yu Takahashi"),
            "Yu Takahashi Fukuwarai"
        );
    }

    #[test]
    fn prefers_synced_provider_item_closest_to_duration() {
        let items = vec![
            ProviderItem {
                source: "lrclib".to_string(),
                track_name: Some("Song".to_string()),
                artist_name: Some("Artist".to_string()),
                album_name: None,
                duration: Some(329.0),
                synced_lyrics: None,
                plain_lyrics: Some("plain".to_string()),
            },
            ProviderItem {
                source: "lrclib".to_string(),
                track_name: Some("Song".to_string()),
                artist_name: Some("Artist".to_string()),
                album_name: None,
                duration: Some(275.0),
                synced_lyrics: Some("[00:10.00] short".to_string()),
                plain_lyrics: None,
            },
            ProviderItem {
                source: "netease".to_string(),
                track_name: Some("Song".to_string()),
                artist_name: Some("Artist".to_string()),
                album_name: None,
                duration: Some(328.0),
                synced_lyrics: Some("[00:21.77] exact".to_string()),
                plain_lyrics: None,
            },
            ProviderItem {
                source: "lrclib".to_string(),
                track_name: Some("Other Song".to_string()),
                artist_name: Some("Wrong Artist".to_string()),
                album_name: None,
                duration: Some(328.2),
                synced_lyrics: Some("[00:01.00] wrong".to_string()),
                plain_lyrics: None,
            },
        ];

        let best = pick_best_provider_match(items, "Song", "Artist", 328.2).expect("match");
        assert_eq!(best.duration, Some(328.0));
        assert!(best.synced_lyrics.unwrap().contains("exact"));
    }
}
