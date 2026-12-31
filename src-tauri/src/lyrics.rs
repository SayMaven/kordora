use std::path::Path;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::error::{KordoraError, KordoraResult};

const SYNC_WORD: &str = "word";
const SYNC_LINE: &str = "line";
const SYNC_PLAIN: &str = "plain";
const ROMA_ATTACH_MS: i32 = 80;
const ROMA_FALLBACK_MS: i32 = 1_000;
const INSTRUMENTAL_GAP_MS: i32 = 5_000;
const DURATION_HARD_MISS_SEC: f64 = 3.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimedLyricPart {
    pub start_ms: i32,
    pub dur_ms: i32,
    pub text: String,
    pub bg: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimedLyricLine {
    pub start_ms: i32,
    pub dur_ms: i32,
    pub text: String,
    pub parts: Vec<TimedLyricPart>,
    pub romanization: Option<String>,
    pub section: Option<String>,
    pub instrumental: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnisonCredit {
    pub video_id: String,
    pub submitter_name: Option<String>,
    pub submitter_key_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricsFetchResult {
    pub source: String,
    pub synced_lrc: Option<String>,
    pub plain_lyrics: Option<String>,
    pub matched_title: Option<String>,
    pub matched_artist: Option<String>,
    pub sync_type: String,
    pub timed_lines: Vec<TimedLyricLine>,
    pub unison_credit: Option<UnisonCredit>,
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
    pub sync_type: String,
    pub timed_lines: Vec<TimedLyricLine>,
    pub unison_credit: Option<UnisonCredit>,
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
    sync_type: String,
    timed_lines: Vec<TimedLyricLine>,
    unison_credit: Option<UnisonCredit>,
}

impl ProviderItem {
    fn new(source: &str) -> Self {
        Self {
            source: source.to_string(),
            track_name: None,
            artist_name: None,
            album_name: None,
            duration: None,
            synced_lyrics: None,
            plain_lyrics: None,
            sync_type: SYNC_PLAIN.to_string(),
            timed_lines: Vec::new(),
            unison_credit: None,
        }
    }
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
    #[serde(default)]
    has_word_sync: Option<bool>,
    #[serde(default)]
    lyricsfile: Option<String>,
}

impl From<LrclibItem> for ProviderItem {
    fn from(item: LrclibItem) -> Self {
        let song_ms = item.duration.map(seconds_to_ms).unwrap_or(0);
        let synced = nonempty_opt(item.synced_lyrics);
        let plain = nonempty_opt(item.plain_lyrics);
        let word_flag = item.has_word_sync.unwrap_or(false);
        let mut sync_type = SYNC_PLAIN.to_string();
        let mut timed_lines = Vec::new();

        if let Some(file) = item
            .lyricsfile
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let parsed = parse_lyricsfile(file, song_ms);
            if parsed.iter().any(|line| !line.parts.is_empty()) {
                timed_lines = insert_instrumentals(parsed, song_ms);
                sync_type = SYNC_WORD.to_string();
            }
        }

        if timed_lines.is_empty()
            && let Some(lrc) = synced.as_deref()
        {
            let parsed = parse_lrc_to_timed_lines(lrc, song_ms);
            let has_parts = parsed.iter().any(|line| !line.parts.is_empty());
            if has_parts || lrc_has_word_tags(lrc) {
                timed_lines = insert_instrumentals(parsed, song_ms);
                sync_type = SYNC_WORD.to_string();
            } else if has_lrc_timestamps(lrc) {
                timed_lines = insert_instrumentals(parsed, song_ms);
                sync_type = SYNC_LINE.to_string();
            }
        }

        if word_flag
            && sync_type != SYNC_WORD
            && timed_lines.iter().any(|line| !line.parts.is_empty())
        {
            sync_type = SYNC_WORD.to_string();
        }
        if sync_type == SYNC_PLAIN && synced.is_some() {
            sync_type = SYNC_LINE.to_string();
        }

        let synced_lyrics = if synced.is_some() {
            synced
        } else if !timed_lines.is_empty() {
            nonempty_owned(timed_lines_to_lrc(&timed_lines))
        } else {
            None
        };

        Self {
            source: "lrclib".to_string(),
            track_name: item.track_name,
            artist_name: item.artist_name,
            album_name: item.album_name,
            duration: item.duration,
            synced_lyrics,
            plain_lyrics: plain,
            sync_type,
            timed_lines,
            unison_credit: None,
        }
    }
}

pub fn clean_title_for_search(title: &str) -> String {
    let mut cleaned = title.to_string();
    for ch in [
        '「', '」', '『', '』', '【', '】', '"', '“', '”', '｜', '|', '/',
    ] {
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
            let before_ok = pos == 0
                || !lower_clean[..pos]
                    .chars()
                    .next_back()
                    .unwrap_or(' ')
                    .is_alphanumeric();
            let end = pos + phrase.len();
            let after_ok = end >= lower_clean.len()
                || !lower_clean[end..]
                    .chars()
                    .next()
                    .unwrap_or(' ')
                    .is_alphanumeric();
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
        || title_clean
            .to_lowercase()
            .contains(&artist_clean.to_lowercase())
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
        .filter(|c| {
            !c.is_whitespace()
                && !matches!(c, '-' | '–' | '—' | '\'' | '"' | '「' | '」' | '(' | ')')
        })
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn has_lyric_content(item: &ProviderItem) -> bool {
    item.synced_lyrics
        .as_ref()
        .is_some_and(|s| !s.trim().is_empty())
        || item
            .plain_lyrics
            .as_ref()
            .is_some_and(|s| !s.trim().is_empty())
        || item
            .timed_lines
            .iter()
            .any(|line| !line.text.trim().is_empty())
}

fn score_provider_item(
    item: &ProviderItem,
    target_title: &str,
    target_artist: &str,
    target_duration_sec: f64,
) -> f64 {
    if !has_lyric_content(item) {
        return -1000.0;
    }

    let mut s = match item.sync_type.as_str() {
        SYNC_WORD => 100.0,
        SYNC_LINE => 60.0,
        _ if item
            .synced_lyrics
            .as_ref()
            .is_some_and(|text| !text.trim().is_empty()) =>
        {
            60.0
        }
        _ => 15.0,
    };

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
        if diff > DURATION_HARD_MISS_SEC {
            s -= 80.0;
        }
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
        .filter(has_lyric_content)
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
    text.lines().any(is_lrc_timestamp_line)
}

fn is_lrc_timestamp_line(line: &str) -> bool {
    let trimmed = line.trim_start();
    let Some(rest) = trimmed.strip_prefix('[') else {
        return false;
    };
    let Some(end) = rest.find(']') else {
        return false;
    };
    let inner = &rest[..end];
    inner.contains(':') && parse_clock_to_ms(inner).is_some()
}

async fn query_lrclib_params(
    client: &reqwest::Client,
    params: &[(&str, &str)],
) -> KordoraResult<Vec<ProviderItem>> {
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
        let structured =
            query_lrclib_params(&client, &[("track_name", track), ("artist_name", artist)]).await?;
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
        let name = song
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let artist = song.get("ar").and_then(|v| v.as_array()).map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        });
        let artist = artist.filter(|s| !s.is_empty());
        let album = song
            .pointer("/al/name")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let duration = song
            .get("dt")
            .and_then(|v| v.as_f64())
            .map(|ms| ms / 1000.0);

        let lyric_url =
            format!("https://music.163.com/api/song/lyric?id={id}&lv=1&kv=1&tv=-1&yv=1&rv=1&yrv=1");
        if let Ok(lrc_resp) = client
            .get(&lyric_url)
            .header("Referer", "https://music.163.com/")
            .send()
            .await
            && lrc_resp.status().is_success()
            && let Ok(lrc_json) = lrc_resp.json::<Value>().await
            && let Some(item) = netease_item_from_payload(name, artist, album, duration, &lrc_json)
        {
            out.push(item);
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
        .query(&[
            ("query", mb_query.as_str()),
            ("fmt", "json"),
            ("limit", "5"),
        ])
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
        let name = song
            .get("name")
            .and_then(|v| v.as_str())
            .map(str::to_string);
        let artist = song.get("singer").and_then(|v| v.as_array()).map(|arr| {
            arr.iter()
                .filter_map(|a| a.get("name").and_then(|n| n.as_str()))
                .collect::<Vec<_>>()
                .join(", ")
        });
        let artist = artist.filter(|s| !s.is_empty());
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
            out.push(synced_or_plain_item(
                "qq_music", name, artist, album, duration, cleaned,
            ));
        }
    }

    Ok(out)
}

async fn query_unison_candidates(
    track_name: &str,
    artist_name: &str,
    duration_sec: f64,
    video_id: Option<&str>,
) -> KordoraResult<Vec<ProviderItem>> {
    let track = track_name.trim();
    let artist = if is_generic_artist(artist_name) {
        ""
    } else {
        artist_name.trim()
    };
    let video = video_id.map(str::trim).filter(|v| !v.is_empty());
    if track.is_empty() && artist.is_empty() && video.is_none() {
        return Ok(Vec::new());
    }

    let client = build_http_client()?;
    let duration_param = (duration_sec > 0.0).then(|| (duration_sec.round() as i64).to_string());
    let mut pairs: Vec<(&str, &str)> = Vec::new();
    if !track.is_empty() {
        pairs.push(("song", track));
    }
    if !artist.is_empty() {
        pairs.push(("artist", artist));
    }
    if let Some(duration) = duration_param.as_deref() {
        pairs.push(("duration", duration));
    }
    if let Some(video_id) = video {
        pairs.push(("v", video_id));
    }

    let resp = client
        .get("https://unison.betterlyrics.org/lyrics")
        .header("Accept", "application/json")
        .query(&pairs)
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Unison error: {e}")))?;

    if resp.status() == reqwest::StatusCode::NOT_FOUND || !resp.status().is_success() {
        return Ok(Vec::new());
    }

    let json: Value = resp.json().await.unwrap_or(Value::Null);
    Ok(provider_items_from_unison_value(&json, duration_sec))
}

async fn gather_multi_provider_candidates(
    track_name: &str,
    artist_name: &str,
    duration_sec: f64,
) -> Vec<ProviderItem> {
    let t1 = track_name.to_string();
    let a1 = artist_name.to_string();
    let h_lrclib = tauri::async_runtime::spawn(async move {
        query_lrclib_with_fallback(&t1, &a1)
            .await
            .unwrap_or_default()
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

    let t4 = track_name.to_string();
    let a4 = artist_name.to_string();
    let h_unison = tauri::async_runtime::spawn(async move {
        query_unison_candidates(&t4, &a4, duration_sec, None)
            .await
            .unwrap_or_default()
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
    if let Ok(mut v) = h_unison.await {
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

    let target_sec = duration_to_sec(duration_ms);
    let (eff_track, eff_artist) = if is_generic_artist(artist_clean) {
        normalize_via_musicbrainz(&track_clean, artist_clean, duration_ms)
            .await
            .unwrap_or_else(|| (track_clean.clone(), artist_clean.to_string()))
    } else {
        (track_clean.clone(), artist_clean.to_string())
    };

    let mut items = gather_multi_provider_candidates(&eff_track, &eff_artist, target_sec).await;
    if items.is_empty()
        && !is_generic_artist(artist_clean)
        && let Some((mb_track, mb_artist)) =
            normalize_via_musicbrainz(&track_clean, artist_clean, duration_ms).await
    {
        items = gather_multi_provider_candidates(&mb_track, &mb_artist, target_sec).await;
    }

    let ranked = rank_provider_matches(items, &track_clean, artist_clean, target_sec);
    Ok(ranked.into_iter().take(15).map(to_candidate).collect())
}

pub async fn fetch_lyrics_waterfall(
    title: &str,
    artist: &str,
    audio_path: &str,
    duration_ms: i64,
) -> KordoraResult<LyricsFetchResult> {
    let song_ms = duration_ms_to_i32(duration_ms);
    // Tier 1.1: Local .lrc file alongside audio
    if let Some(local_lrc) = find_local_lrc(audio_path) {
        let timed_lines =
            insert_instrumentals(parse_lrc_to_timed_lines(&local_lrc, song_ms), song_ms);
        return Ok(LyricsFetchResult {
            source: "local_lrc".to_string(),
            synced_lrc: Some(local_lrc),
            plain_lyrics: None,
            matched_title: Some(title.to_string()),
            matched_artist: Some(artist.to_string()),
            sync_type: SYNC_LINE.to_string(),
            timed_lines,
            unison_credit: None,
        });
    }

    // Tier 1.2 + Tier 2 Multi-Provider Waterfall: Unison + LRCLIB + NetEase + QQ Music
    let title_clean = clean_title_for_search(title);
    let query = clean_search_query(title, artist);
    if query.is_empty() {
        return Err(KordoraError::InvalidInput(
            "Judul lagu kosong untuk pencarian lirik".to_string(),
        ));
    }

    let target_sec = duration_to_sec(duration_ms);
    let (eff_title, eff_artist) = if is_generic_artist(artist) {
        normalize_via_musicbrainz(&title_clean, artist, duration_ms)
            .await
            .unwrap_or_else(|| (title_clean.clone(), artist.to_string()))
    } else {
        (title_clean.clone(), artist.to_string())
    };

    let mut items = gather_multi_provider_candidates(&eff_title, &eff_artist, target_sec).await;
    if items.is_empty()
        && !is_generic_artist(artist)
        && let Some((mb_title, mb_artist)) =
            normalize_via_musicbrainz(&title_clean, artist, duration_ms).await
    {
        items = gather_multi_provider_candidates(&mb_title, &mb_artist, target_sec).await;
    }

    let best = pick_best_provider_match(items, title, artist, target_sec).ok_or_else(|| {
        KordoraError::NotFound(format!(
            "Lirik untuk '{query}' tidak ditemukan di Unison, LRCLIB, NetEase, maupun QQ Music"
        ))
    })?;

    Ok(to_fetch_result(best))
}

fn duration_to_sec(duration_ms: i64) -> f64 {
    if duration_ms > 0 {
        duration_ms as f64 / 1000.0
    } else {
        0.0
    }
}

fn duration_ms_to_i32(duration_ms: i64) -> i32 {
    i32::try_from(duration_ms.max(0)).unwrap_or(i32::MAX)
}

fn seconds_to_ms(seconds: f64) -> i32 {
    if !seconds.is_finite() || seconds <= 0.0 {
        return 0;
    }
    let ms = seconds * 1000.0;
    if ms >= i32::MAX as f64 {
        i32::MAX
    } else {
        ms.round() as i32
    }
}

fn nonempty_opt(value: Option<String>) -> Option<String> {
    value.filter(|s| !s.trim().is_empty())
}

fn nonempty_owned(value: String) -> Option<String> {
    nonempty_opt(Some(value))
}

fn normalize_sync(sync: &str) -> String {
    match sync {
        SYNC_WORD | SYNC_LINE | SYNC_PLAIN => sync.to_string(),
        _ => SYNC_PLAIN.to_string(),
    }
}

fn to_candidate(item: ProviderItem) -> LyricsCandidate {
    LyricsCandidate {
        source: item.source,
        track_name: item.track_name,
        artist_name: item.artist_name,
        album_name: item.album_name,
        duration: item.duration,
        synced_lrc: nonempty_opt(item.synced_lyrics),
        plain_lyrics: nonempty_opt(item.plain_lyrics),
        sync_type: normalize_sync(&item.sync_type),
        timed_lines: item.timed_lines,
        unison_credit: item.unison_credit,
    }
}

fn to_fetch_result(item: ProviderItem) -> LyricsFetchResult {
    LyricsFetchResult {
        source: item.source,
        synced_lrc: nonempty_opt(item.synced_lyrics),
        plain_lyrics: nonempty_opt(item.plain_lyrics),
        matched_title: item.track_name,
        matched_artist: item.artist_name,
        sync_type: normalize_sync(&item.sync_type),
        timed_lines: item.timed_lines,
        unison_credit: item.unison_credit,
    }
}

fn synced_or_plain_item(
    source: &str,
    track_name: Option<String>,
    artist_name: Option<String>,
    album_name: Option<String>,
    duration: Option<f64>,
    raw: String,
) -> ProviderItem {
    let song_ms = duration.map(seconds_to_ms).unwrap_or(0);
    let mut item = ProviderItem::new(source);
    item.track_name = track_name;
    item.artist_name = artist_name;
    item.album_name = album_name;
    item.duration = duration;
    if has_lrc_timestamps(&raw) {
        item.sync_type = SYNC_LINE.to_string();
        item.timed_lines = insert_instrumentals(parse_lrc_to_timed_lines(&raw, song_ms), song_ms);
        item.synced_lyrics = Some(raw);
    } else {
        item.sync_type = SYNC_PLAIN.to_string();
        item.plain_lyrics = Some(raw);
    }
    item
}

fn part(start_ms: i32, dur_ms: i32, text: impl Into<String>, bg: bool) -> TimedLyricPart {
    TimedLyricPart {
        start_ms,
        dur_ms,
        text: text.into(),
        bg,
    }
}

fn lyric_line(
    start_ms: i32,
    dur_ms: i32,
    text: impl Into<String>,
    parts: Vec<TimedLyricPart>,
) -> TimedLyricLine {
    TimedLyricLine {
        start_ms,
        dur_ms,
        text: text.into(),
        parts,
        romanization: None,
        section: None,
        instrumental: false,
    }
}

fn instrumental_line(start_ms: i32, dur_ms: i32) -> TimedLyricLine {
    TimedLyricLine {
        start_ms,
        dur_ms,
        text: String::new(),
        parts: Vec::new(),
        romanization: None,
        section: None,
        instrumental: true,
    }
}

fn should_drop_lyric_text(text: &str) -> bool {
    let trimmed = text.trim();
    trimmed.is_empty()
        || trimmed.starts_with('{')
        || is_netease_notice(trimmed)
        || is_credit_line(trimmed)
}

fn is_netease_notice(text: &str) -> bool {
    text.contains("纯音乐，请欣赏")
        || text.contains("纯音乐,请欣赏")
        || text.contains("此歌曲为没有填词的纯音乐")
        || text.contains("请您欣赏")
}

fn is_credit_line(text: &str) -> bool {
    let lower = text.trim().to_lowercase();
    const PREFIXES: &[&str] = &[
        "作词",
        "作曲",
        "编曲",
        "制作人",
        "出品人",
        "出品",
        "监制",
        "吉他",
        "贝斯",
        "鼓手",
        "键盘",
        "和声",
        "混音师",
        "混音助理",
        "混音",
        "母带工程师",
        "母带",
        "录音",
        "弦乐",
        "编程",
        "封面",
        "企划",
        "统筹",
        "音频工程师",
        "主人声",
        "词：",
        "词:",
        "曲：",
        "曲:",
        "lyricist",
        "composer",
        "arranger",
        "producer",
        "producers",
        "mixed by",
        "mastered by",
        "written by",
        "lyrics by",
        "music by",
    ];
    PREFIXES.iter().any(|prefix| {
        lower.strip_prefix(prefix).is_some_and(|rest| {
            rest.is_empty() || rest.starts_with([':', '：', ' ', '/', '-', '—', '–', '.', '・'])
        })
    })
}

fn parse_clock_to_ms(raw: &str) -> Option<i32> {
    let raw = raw
        .trim()
        .trim_matches(|c| matches!(c, '[' | ']' | '<' | '>'))
        .trim();
    if raw.is_empty() {
        return None;
    }
    if let Some(ms) = raw.strip_suffix("ms").or_else(|| raw.strip_suffix("MS")) {
        return parse_ms_number(ms.trim());
    }
    let raw = raw.strip_suffix(['s', 'S']).unwrap_or(raw);
    let raw = raw.replace(',', ".");
    let parts: Vec<&str> = raw.split(':').collect();
    let (hours, mins, sec) = match parts.as_slice() {
        [hours, mins, sec] => (*hours, *mins, *sec),
        [mins, sec] => ("0", *mins, *sec),
        [sec] => ("0", "0", *sec),
        _ => return None,
    };
    let hours: i32 = hours.parse().ok()?;
    let mins: i32 = mins.parse().ok()?;
    let sec_ms = parse_seconds_component(sec)?;
    Some(
        hours
            .saturating_mul(3_600_000)
            .saturating_add(mins.saturating_mul(60_000))
            .saturating_add(sec_ms),
    )
}

fn parse_seconds_component(sec: &str) -> Option<i32> {
    let (whole, frac) = sec.split_once('.').unwrap_or((sec, ""));
    let whole: i32 = whole.parse().ok()?;
    if frac.is_empty() {
        return Some(whole.saturating_mul(1000));
    }
    let digits: String = frac
        .chars()
        .filter(|c| c.is_ascii_digit())
        .take(4)
        .collect();
    if digits.is_empty() {
        return Some(whole.saturating_mul(1000));
    }
    let mut padded = digits;
    while padded.len() < 3 {
        padded.push('0');
    }
    let mut ms: i32 = padded[..3].parse().ok()?;
    if padded.len() > 3 && padded.as_bytes()[3] >= b'5' {
        ms += 1;
    }
    if ms >= 1000 {
        Some(whole.saturating_add(1).saturating_mul(1000))
    } else {
        Some(whole.saturating_mul(1000).saturating_add(ms))
    }
}

fn parse_ms_number(raw: &str) -> Option<i32> {
    let raw = raw.trim().trim_matches(|c| c == '"' || c == '\'');
    if let Ok(value) = raw.parse::<i32>() {
        return Some(value);
    }
    raw.parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
        .map(|v| v.round() as i32)
}

fn lrc_offset_ms(text: &str) -> i32 {
    for line in text.lines() {
        let lower = line.trim().to_ascii_lowercase();
        let Some(rest) = lower.strip_prefix("[offset:") else {
            continue;
        };
        let Some(end) = rest.find(']') else {
            continue;
        };
        if let Ok(value) = rest[..end].trim().parse::<i32>() {
            return value;
        }
    }
    0
}

fn split_lrc_stamps(line: &str) -> (Vec<i32>, &str) {
    let mut stamps = Vec::new();
    let mut rest = line.trim();
    while let Some(inner) = rest.strip_prefix('[') {
        let Some(end) = inner.find(']') else {
            break;
        };
        let tag = &inner[..end];
        if tag.contains(':')
            && let Some(ms) = parse_clock_to_ms(tag)
        {
            stamps.push(ms);
            rest = inner[end + 1..].trim_start();
            continue;
        }
        break;
    }
    (stamps, rest)
}

fn parse_enhanced_words(content: &str) -> (String, Vec<TimedLyricPart>) {
    if !content.contains('<') {
        return (content.to_string(), Vec::new());
    }
    let mut parts = Vec::new();
    let mut i = 0;
    let mut found = false;
    let first_tag = content.find('<').unwrap_or(0);
    let prefix = &content[..first_tag];
    while i < content.len() {
        let Some(rel) = content[i..].find('<') else {
            break;
        };
        let start = i + rel;
        let Some(gt) = content[start..].find('>') else {
            break;
        };
        let inside = &content[start + 1..start + gt];
        if let Some(ms) = parse_clock_to_ms(inside) {
            found = true;
            let word_start = start + gt + 1;
            let word_end = content[word_start..]
                .find('<')
                .map(|pos| word_start + pos)
                .unwrap_or(content.len());
            parts.push(part(ms, 0, &content[word_start..word_end], false));
            i = word_end;
            continue;
        }
        i = start + 1;
    }
    if !found || parts.is_empty() {
        return (content.to_string(), Vec::new());
    }
    if !prefix.is_empty()
        && let Some(first) = parts.first_mut()
    {
        first.text.insert_str(0, prefix);
    }
    let text = parts.iter().map(|word| word.text.as_str()).collect();
    (text, parts)
}

fn lrc_has_word_tags(text: &str) -> bool {
    text.lines().any(|line| {
        let (_, content) = split_lrc_stamps(line.trim());
        !parse_enhanced_words(content).1.is_empty()
    })
}

fn parse_lrc_to_timed_lines(text: &str, song_ms: i32) -> Vec<TimedLyricLine> {
    let offset = lrc_offset_ms(text);
    let mut lines = Vec::new();
    for raw in text.lines() {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let (stamps, content) = split_lrc_stamps(trimmed);
        if stamps.is_empty() {
            continue;
        }
        let (parsed_text, parts) = parse_enhanced_words(content);
        let display = if parsed_text.trim().is_empty() {
            content.trim().to_string()
        } else {
            parsed_text
        };
        if display.trim().is_empty() {
            continue;
        }
        if parts.is_empty() {
            for stamp in stamps {
                lines.push(lyric_line(
                    stamp.saturating_add(offset),
                    0,
                    display.clone(),
                    Vec::new(),
                ));
            }
        } else {
            let anchor = parts[0].start_ms;
            let best = stamps
                .iter()
                .copied()
                .min_by_key(|stamp| (stamp - anchor).abs())
                .unwrap_or(anchor);
            for stamp in stamps {
                let line_parts = if stamp == best {
                    parts.clone()
                } else {
                    Vec::new()
                };
                lines.push(lyric_line(
                    stamp.saturating_add(offset),
                    0,
                    display.clone(),
                    line_parts,
                ));
            }
        }
    }
    lines.sort_by_key(|line| line.start_ms);
    fill_missing_durations(&mut lines, song_ms);
    lines
}

fn looks_like_yrc_line(line: &str) -> bool {
    let Some(rest) = line.trim().strip_prefix('[') else {
        return false;
    };
    let Some(end) = rest.find(']') else {
        return false;
    };
    let header = &rest[..end];
    if header.contains(':') {
        return false;
    }
    let mut parts = header.split(',');
    let Some(start) = parts.next() else {
        return false;
    };
    let Some(dur) = parts.next() else {
        return false;
    };
    start.trim().parse::<i32>().is_ok() && dur.trim().parse::<i32>().is_ok()
}

fn find_next_word_tag(text: &str) -> Option<usize> {
    let mut rest = text;
    let mut offset = 0;
    while let Some(idx) = rest.find('(') {
        let after = &rest[idx + 1..];
        if after.chars().next().is_some_and(|c| c.is_ascii_digit()) {
            return Some(offset + idx);
        }
        let next = idx + 1;
        offset += next;
        rest = &rest[next..];
    }
    None
}

fn parse_yrc_words(body: &str) -> Vec<TimedLyricPart> {
    let mut parts = Vec::new();
    let mut rest = body;
    while let Some(open) = find_next_word_tag(rest) {
        let after = &rest[open + 1..];
        let Some(close) = after.find(')') else {
            break;
        };
        let inside = &after[..close];
        let nums: Vec<&str> = inside.split(',').collect();
        if nums.len() < 2 {
            rest = &after[close + 1..];
            continue;
        }
        let Ok(start_ms) = nums[0].trim().parse::<i32>() else {
            rest = &after[close + 1..];
            continue;
        };
        let dur_ms = nums[1].trim().parse::<i32>().unwrap_or(0).max(0);
        let bg = nums
            .get(2)
            .and_then(|flag| flag.trim().parse::<i32>().ok())
            .unwrap_or(0)
            != 0;
        let text_and_rest = &after[close + 1..];
        let (word, next_rest) = match find_next_word_tag(text_and_rest) {
            Some(idx) => (&text_and_rest[..idx], &text_and_rest[idx..]),
            None => (text_and_rest, ""),
        };
        if !word.is_empty() {
            parts.push(part(start_ms, dur_ms, word, bg));
        }
        rest = next_rest;
    }
    parts
}

fn parse_yrc_line(line: &str) -> Option<TimedLyricLine> {
    let line = line.trim();
    if !looks_like_yrc_line(line) {
        return None;
    }
    let rest = line.strip_prefix('[')?;
    let end = rest.find(']')?;
    let mut nums = rest[..end].split(',');
    let start: i32 = nums.next()?.trim().parse().ok()?;
    let dur: i32 = nums.next()?.trim().parse().ok()?;
    let body = &rest[end + 1..];
    let words = parse_yrc_words(body);
    let text = if words.is_empty() {
        body.trim().to_string()
    } else {
        words.iter().map(|word| word.text.as_str()).collect()
    };
    if should_drop_lyric_text(&text) {
        return None;
    }
    Some(lyric_line(start, dur.max(0), text, words))
}

fn is_netease_credit_line(text: &str) -> bool {
    let trimmed = text.trim();
    let Some(colon_idx) = trimmed.find([':', '：']) else {
        return false;
    };
    let head = trimmed[..colon_idx].trim();
    if head.is_empty() || head.chars().count() > 40 {
        return false;
    }
    const CREDIT_PREFIXES: &[&str] = &[
        "OP",
        "SP",
        "作词",
        "作詞",
        "作曲",
        "编曲",
        "編曲",
        "混音",
        "母带",
        "母帶",
        "制作人",
        "製作人",
        "监制",
        "監製",
        "合声",
        "和声",
        "和聲",
        "配唱",
        "录音",
        "錄音",
        "统筹",
        "統籌",
        "音乐统筹",
        "音樂統籌",
        "吉他",
        "贝斯",
        "钢琴",
        "弦乐",
        "营销",
        "宣传",
        "企划",
        "出品",
        "发行",
        "發行",
        "词",
        "曲",
        "Lyricist",
        "Composer",
        "Arranger",
        "Producer",
        "Mixed by",
        "Mastered by",
        "Backing vocals",
        "Harmony writing",
    ];
    CREDIT_PREFIXES.iter().any(|prefix| head.starts_with(prefix))
}

fn parse_yrc(text: &str) -> Vec<TimedLyricLine> {
    let mut lines = Vec::new();
    for raw in text.lines() {
        if let Some(line) = parse_yrc_line(raw) {
            if is_netease_credit_line(&line.text) {
                continue;
            }
            lines.push(line);
        }
    }
    lines.sort_by_key(|line| line.start_ms);
    lines
}

fn parse_roma_stamps(text: &str) -> Vec<(i32, String)> {
    let mut out = Vec::new();
    for raw in text.lines() {
        let trimmed = raw.trim();
        if trimmed.is_empty() || !looks_like_yrc_line(trimmed) {
            continue;
        }
        if let Some(line) = parse_yrc_line(trimmed)
            && !line.text.trim().is_empty()
        {
            out.push((line.start_ms, line.text));
        }
    }
    for line in parse_lrc_to_timed_lines(text, 0) {
        if should_drop_lyric_text(&line.text) {
            continue;
        }
        out.push((line.start_ms, line.text));
    }
    out
}

fn attach_romanization(lines: &mut [TimedLyricLine], roma: &[(i32, String)]) {
    for line in lines.iter_mut() {
        if line.instrumental || line.romanization.is_some() || line.text.trim().is_empty() {
            continue;
        }
        let mut best: Option<(i32, usize)> = None;
        for (idx, (start, text)) in roma.iter().enumerate() {
            if text.trim().is_empty() || should_drop_lyric_text(text) {
                continue;
            }
            let diff = (start - line.start_ms).abs();
            if diff <= ROMA_ATTACH_MS && best.is_none_or(|(prev, _)| diff < prev) {
                best = Some((diff, idx));
            }
        }
        if let Some((_, idx)) = best {
            line.romanization = Some(roma[idx].1.trim().to_string());
        }
    }
}

fn attach_romalrc_fallback(lines: &mut [TimedLyricLine], roma: &[(i32, String)]) {
    for line in lines.iter_mut() {
        if line.instrumental || line.romanization.is_some() {
            continue;
        }
        let norm_line = normalize_for_match(&line.text);
        if norm_line.is_empty() {
            continue;
        }
        let mut best: Option<(i32, usize)> = None;
        for (idx, (start, text)) in roma.iter().enumerate() {
            let diff = (start - line.start_ms).abs();
            if diff > ROMA_FALLBACK_MS || normalize_for_match(text) != norm_line {
                continue;
            }
            if best.is_none_or(|(prev, _)| diff < prev) {
                best = Some((diff, idx));
            }
        }
        if let Some((_, idx)) = best {
            line.romanization = Some(roma[idx].1.trim().to_string());
        }
    }
}

fn fill_missing_durations(lines: &mut [TimedLyricLine], song_ms: i32) {
    let len = lines.len();
    for i in 0..len {
        if lines[i].dur_ms <= 0 {
            let end = if i + 1 < len {
                lines[i + 1].start_ms
            } else if song_ms > lines[i].start_ms {
                song_ms
            } else {
                lines[i].start_ms
            };
            lines[i].dur_ms = (end - lines[i].start_ms).max(0);
        }
        finalize_part_durations(&mut lines[i]);
    }
}

fn finalize_part_durations(line: &mut TimedLyricLine) {
    let line_end = line.start_ms.saturating_add(line.dur_ms);
    let len = line.parts.len();
    for i in 0..len {
        if line.parts[i].dur_ms > 0 {
            continue;
        }
        let end = if i + 1 < len {
            line.parts[i + 1].start_ms
        } else {
            line_end.max(line.parts[i].start_ms)
        };
        line.parts[i].dur_ms = (end - line.parts[i].start_ms).max(0);
    }
}

fn insert_instrumentals(lines: Vec<TimedLyricLine>, song_ms: i32) -> Vec<TimedLyricLine> {
    if lines.is_empty() {
        return if song_ms > INSTRUMENTAL_GAP_MS {
            vec![instrumental_line(0, song_ms)]
        } else {
            Vec::new()
        };
    }

    let mut out = Vec::with_capacity(lines.len() + 2);
    let first_start = lines[0].start_ms;
    if first_start > INSTRUMENTAL_GAP_MS {
        out.push(instrumental_line(0, first_start));
    }
    let mut prev_end = 0;
    for (i, line) in lines.into_iter().enumerate() {
        if i > 0 {
            let gap = line.start_ms - prev_end;
            if gap > INSTRUMENTAL_GAP_MS {
                out.push(instrumental_line(prev_end, gap));
            }
        }
        prev_end = line.start_ms.saturating_add(line.dur_ms.max(0));
        out.push(line);
    }
    if song_ms > prev_end && song_ms - prev_end > INSTRUMENTAL_GAP_MS {
        out.push(instrumental_line(prev_end, song_ms - prev_end));
    }
    out
}

fn format_lrc_timestamp(ms: i32) -> String {
    let ms = ms.max(0);
    let total_cs = ms / 10;
    let min = total_cs / 6000;
    let sec = (total_cs / 100) % 60;
    let cs = total_cs % 100;
    format!("[{min:02}:{sec:02}.{cs:02}]")
}

fn timed_lines_to_lrc(lines: &[TimedLyricLine]) -> String {
    let mut out = String::new();
    for line in lines {
        if line.instrumental || line.text.trim().is_empty() {
            continue;
        }
        out.push_str(&format_lrc_timestamp(line.start_ms));
        out.push_str(line.text.trim());
        out.push('\n');
    }
    out
}

fn netease_item_from_payload(
    name: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    duration_sec: Option<f64>,
    lyric_json: &Value,
) -> Option<ProviderItem> {
    let raw_lrc = lyric_json
        .pointer("/lrc/lyric")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let raw_yrc = lyric_json
        .pointer("/yrc/lyric")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let raw_roma = lyric_json
        .pointer("/romalrc/lyric")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let raw_yroma = lyric_json
        .pointer("/yromalrc/lyric")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if raw_lrc.trim().is_empty() && raw_yrc.trim().is_empty() {
        return None;
    }

    let song_ms = duration_sec.map(seconds_to_ms).unwrap_or(0);
    let mut item = ProviderItem::new("netease");
    item.track_name = name;
    item.artist_name = artist;
    item.album_name = album;
    item.duration = duration_sec;

    let yrc_lines = parse_yrc(raw_yrc);
    if !yrc_lines.is_empty() {
        let mut lines = yrc_lines;
        attach_romanization(&mut lines, &parse_roma_stamps(raw_yroma));
        attach_romalrc_fallback(&mut lines, &parse_roma_stamps(raw_roma));
        item.sync_type = SYNC_WORD.to_string();
        item.timed_lines = insert_instrumentals(lines, song_ms);
        item.synced_lyrics = if has_lrc_timestamps(raw_lrc) {
            Some(raw_lrc.trim().to_string())
        } else {
            nonempty_owned(timed_lines_to_lrc(&item.timed_lines))
        };
        return Some(item);
    }

    if has_lrc_timestamps(raw_lrc) {
        let mut lines = parse_lrc_to_timed_lines(raw_lrc, song_ms);
        lines.retain(|line| !should_drop_lyric_text(&line.text));
        if lines.is_empty() {
            return None;
        }
        for line in &mut lines {
            line.dur_ms = 0;
        }
        fill_missing_durations(&mut lines, song_ms);
        attach_romanization(&mut lines, &parse_roma_stamps(raw_roma));
        item.sync_type = SYNC_LINE.to_string();
        item.timed_lines = insert_instrumentals(lines, song_ms);
        item.synced_lyrics = Some(raw_lrc.trim().to_string());
        return Some(item);
    }

    let plain = if raw_lrc.trim().is_empty() {
        raw_yrc.trim()
    } else {
        raw_lrc.trim()
    };
    if should_drop_lyric_text(plain) {
        return None;
    }
    item.sync_type = SYNC_PLAIN.to_string();
    item.plain_lyrics = Some(plain.to_string());
    Some(item)
}

struct LyricsFileLine {
    text: String,
    start_ms: i32,
    end_ms: i32,
    words: Vec<(String, i32)>,
}

fn leading_ws(line: &str) -> usize {
    line.chars()
        .take_while(|c| *c == ' ' || *c == '\t')
        .map(|c| if c == '\t' { 2 } else { 1 })
        .sum()
}

fn unquote_yaml(raw: &str) -> String {
    let raw = raw.trim();
    if raw == "''" || raw == "\"\"" {
        return String::new();
    }
    if let Some(inner) = raw.strip_prefix('\'').and_then(|s| s.strip_suffix('\'')) {
        return inner.replace("''", "'");
    }
    if let Some(inner) = raw.strip_prefix('"').and_then(|s| s.strip_suffix('"')) {
        return inner.replace("\\\"", "\"").replace("\\n", "\n");
    }
    raw.to_string()
}

fn lyricsfile_to_line(line: LyricsFileLine) -> TimedLyricLine {
    let parts = line
        .words
        .into_iter()
        .filter(|(text, _)| !text.is_empty())
        .map(|(text, start)| part(start, 0, text, false))
        .collect();
    let dur = if line.end_ms > line.start_ms {
        line.end_ms - line.start_ms
    } else {
        0
    };
    lyric_line(line.start_ms, dur, line.text, parts)
}

fn parse_lyricsfile(text: &str, song_ms: i32) -> Vec<TimedLyricLine> {
    let mut lines = Vec::new();
    let mut current: Option<LyricsFileLine> = None;
    let mut in_words = false;
    let mut line_dash_indent: Option<usize> = None;
    let mut time_target_word = false;

    for raw in text.lines() {
        let indent = leading_ws(raw);
        let trimmed = raw.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("- text:") {
            let is_word = in_words && line_dash_indent.is_some_and(|dash| indent > dash);
            if is_word {
                if let Some(line) = current.as_mut() {
                    line.words.push((unquote_yaml(rest), 0));
                    time_target_word = true;
                }
            } else {
                if let Some(done) = current.take() {
                    lines.push(lyricsfile_to_line(done));
                }
                line_dash_indent = Some(indent);
                in_words = false;
                time_target_word = false;
                current = Some(LyricsFileLine {
                    text: unquote_yaml(rest),
                    start_ms: 0,
                    end_ms: 0,
                    words: Vec::new(),
                });
            }
            continue;
        }
        if trimmed == "words:" || trimmed.starts_with("words:") {
            in_words = true;
            time_target_word = false;
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("start_ms:") {
            let ms = parse_ms_number(rest).unwrap_or(0);
            if let Some(line) = current.as_mut() {
                if time_target_word {
                    if let Some(word) = line.words.last_mut() {
                        word.1 = ms;
                    }
                } else {
                    line.start_ms = ms;
                }
            }
            continue;
        }
        if let Some(rest) = trimmed.strip_prefix("end_ms:") {
            let ms = parse_ms_number(rest).unwrap_or(0);
            if !time_target_word && let Some(line) = current.as_mut() {
                line.end_ms = ms;
            }
        }
    }
    if let Some(done) = current.take() {
        lines.push(lyricsfile_to_line(done));
    }
    lines.retain(|line| !line.text.trim().is_empty() || !line.parts.is_empty());
    lines.sort_by_key(|line| line.start_ms);
    fill_missing_durations(&mut lines, song_ms);
    lines
}

fn decode_xml(text: &str) -> String {
    if !text.contains('&') {
        return text.to_string();
    }
    text.replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
        .replace("&#39;", "'")
        .replace("&amp;", "&")
}

fn xml_text_content(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(start) = rest.find('<') {
        out.push_str(&rest[..start]);
        let Some(end) = rest[start..].find('>') else {
            break;
        };
        rest = &rest[start + end + 1..];
    }
    out.push_str(rest);
    decode_xml(&out)
}

fn tag_local_name(tag_body: &str) -> &str {
    let body = tag_body
        .trim()
        .trim_start_matches('/')
        .trim_end_matches('/')
        .trim();
    let name = body.split_whitespace().next().unwrap_or(body);
    name.rsplit(':').next().unwrap_or(name)
}

fn xml_attr<'a>(tag: &'a str, key: &str) -> Option<&'a str> {
    let mut rest = tag;
    while let Some(idx) = rest.find(key) {
        let before_ok = idx == 0
            || !rest[..idx]
                .chars()
                .next_back()
                .unwrap_or(' ')
                .is_ascii_alphanumeric();
        if before_ok {
            let after = rest[idx + key.len()..].trim_start();
            if let Some(quoted) = after.strip_prefix('=') {
                let quoted = quoted.trim_start();
                if let Some(quote) = quoted.chars().next()
                    && (quote == '"' || quote == '\'')
                {
                    let inner = &quoted[quote.len_utf8()..];
                    if let Some(end) = inner.find(quote) {
                        return Some(&inner[..end]);
                    }
                }
            }
        }
        let next = idx + key.len();
        if next >= rest.len() {
            break;
        }
        rest = &rest[next..];
    }
    None
}

fn find_matching_close(xml: &str, from: usize, name: &str) -> Option<usize> {
    let mut i = from;
    let mut depth = 1_i32;
    while i < xml.len() {
        let rel = xml[i..].find('<')?;
        let start = i + rel;
        let gt = xml[start..].find('>')?;
        let tag_body = xml[start + 1..start + gt].trim();
        i = start + gt + 1;
        if tag_body.starts_with('!') || tag_body.starts_with('?') {
            continue;
        }
        let is_close = tag_body.starts_with('/');
        let self_closing = tag_body.ends_with('/');
        let local = tag_local_name(tag_body);
        if !local.eq_ignore_ascii_case(name) {
            continue;
        }
        if is_close {
            depth -= 1;
            if depth == 0 {
                return Some(start);
            }
        } else if !self_closing {
            depth += 1;
        }
    }
    None
}

fn skip_close_tag(xml: &str, close_at: usize) -> usize {
    xml[close_at..]
        .find('>')
        .map(|pos| close_at + pos + 1)
        .unwrap_or(xml.len())
}

fn append_loose_text(parts: &mut [TimedLyricPart], text: &str) {
    if text.is_empty() {
        return;
    }
    let normalized = if text.chars().all(|c| c.is_whitespace())
        && (text.contains('\n') || text.contains('\r'))
    {
        " ".to_string()
    } else {
        text.to_string()
    };
    if let Some(last) = parts.last_mut() {
        last.text.push_str(&normalized);
    }
}

fn parse_ttml_spans(inner: &str, inherited_bg: bool) -> Vec<TimedLyricPart> {
    let mut parts = Vec::new();
    let mut i = 0;
    while i < inner.len() {
        let Some(rel) = inner[i..].find('<') else {
            append_loose_text(&mut parts, &decode_xml(&inner[i..]));
            break;
        };
        if rel > 0 {
            append_loose_text(&mut parts, &decode_xml(&inner[i..i + rel]));
        }
        let start = i + rel;
        let Some(gt) = inner[start..].find('>') else {
            break;
        };
        let tag_body = inner[start + 1..start + gt].trim();
        let after = start + gt + 1;
        if tag_body.starts_with('/') || tag_body.starts_with('!') || tag_body.starts_with('?') {
            i = after;
            continue;
        }
        let local = tag_local_name(tag_body);
        if local != "span" || tag_body.ends_with('/') {
            i = after;
            continue;
        }
        let Some(close_at) = find_matching_close(inner, after, "span") else {
            break;
        };
        let span_inner = &inner[after..close_at];
        i = skip_close_tag(inner, close_at);
        let role_bg =
            xml_attr(tag_body, "role").is_some_and(|role| role.eq_ignore_ascii_case("x-bg"));
        let bg = inherited_bg || role_bg;
        if let Some(start_ms) = xml_attr(tag_body, "begin").and_then(parse_clock_to_ms) {
            let nested = parse_ttml_spans(span_inner, bg);
            if nested.is_empty() {
                let text = xml_text_content(span_inner);
                let dur = xml_attr(tag_body, "end")
                    .and_then(parse_clock_to_ms)
                    .map(|end| (end - start_ms).max(0))
                    .unwrap_or(0);
                if !text.is_empty() {
                    parts.push(part(start_ms, dur, text, bg));
                }
            } else {
                parts.extend(nested);
            }
        } else {
            parts.extend(parse_ttml_spans(span_inner, bg));
        }
    }
    parts
}

fn ttml_line_from_p(tag: &str, inner: &str, section: Option<String>) -> Option<TimedLyricLine> {
    let start = xml_attr(tag, "begin")
        .and_then(parse_clock_to_ms)
        .unwrap_or(0);
    let end = xml_attr(tag, "end").and_then(parse_clock_to_ms);
    let parts = parse_ttml_spans(inner, false);
    let text = if parts.is_empty() {
        xml_text_content(inner)
    } else {
        parts.iter().map(|word| word.text.as_str()).collect()
    };
    let text = text.trim().to_string();
    if text.is_empty() && parts.is_empty() {
        return None;
    }
    let dur = end.map(|value| (value - start).max(0)).unwrap_or(0);
    let mut line = lyric_line(start, dur, text, parts);
    line.section = section.filter(|value| !value.is_empty());
    finalize_part_durations(&mut line);
    Some(line)
}

fn parse_ttml(xml: &str) -> Vec<TimedLyricLine> {
    let mut lines = Vec::new();
    let mut section_stack: Vec<Option<String>> = Vec::new();
    let mut i = 0;
    while i < xml.len() {
        let Some(rel) = xml[i..].find('<') else {
            break;
        };
        let start = i + rel;
        let Some(gt) = xml[start..].find('>') else {
            break;
        };
        let tag_body = xml[start + 1..start + gt].trim();
        i = start + gt + 1;
        if tag_body.starts_with('!') || tag_body.starts_with('?') {
            continue;
        }
        let is_close = tag_body.starts_with('/');
        let self_closing = tag_body.ends_with('/');
        let local = tag_local_name(tag_body);
        if is_close {
            if local.eq_ignore_ascii_case("div") {
                section_stack.pop();
            }
            continue;
        }
        if local.eq_ignore_ascii_case("div") {
            let song_part = xml_attr(tag_body, "songPart").map(str::to_string);
            section_stack.push(song_part);
            if self_closing {
                section_stack.pop();
            }
            continue;
        }
        if !local.eq_ignore_ascii_case("p") || self_closing {
            continue;
        }
        let Some(close_at) = find_matching_close(xml, i, "p") else {
            break;
        };
        let inner = &xml[i..close_at];
        i = skip_close_tag(xml, close_at);
        let section = xml_attr(tag_body, "songPart")
            .map(str::to_string)
            .or_else(|| section_stack.iter().rev().find_map(|value| value.clone()));
        if let Some(line) = ttml_line_from_p(tag_body, inner, section) {
            lines.push(line);
        }
    }
    lines.sort_by_key(|line| line.start_ms);
    lines
}

fn unison_entries(value: &Value) -> Vec<&Value> {
    if let Some(data) = value.get("data") {
        if let Some(arr) = data.as_array() {
            return arr.iter().collect();
        }
        if data.is_object() {
            return vec![data];
        }
    }
    if value.get("lyrics").is_some() || value.get("format").is_some() {
        return vec![value];
    }
    value
        .as_array()
        .map(|arr| arr.iter().collect())
        .unwrap_or_default()
}

fn unison_credit_from(entry: &Value) -> Option<UnisonCredit> {
    let video_id = entry
        .get("videoId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())?;
    Some(UnisonCredit {
        video_id: video_id.to_string(),
        submitter_name: entry
            .pointer("/submitter/displayName")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string),
        submitter_key_id: entry
            .pointer("/submitter/keyId")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(str::to_string),
    })
}

fn provider_items_from_unison_value(
    value: &Value,
    fallback_duration_sec: f64,
) -> Vec<ProviderItem> {
    unison_entries(value)
        .into_iter()
        .filter_map(|entry| unison_entry_to_item(entry, fallback_duration_sec))
        .collect()
}

fn unison_entry_to_item(entry: &Value, fallback_duration_sec: f64) -> Option<ProviderItem> {
    let lyrics = entry
        .get("lyrics")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim();
    if lyrics.is_empty() {
        return None;
    }
    let format = entry
        .get("format")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let sync_raw = entry
        .get("syncType")
        .or_else(|| entry.get("sync_type"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    let response_duration = entry
        .get("duration")
        .and_then(|v| v.as_f64())
        .filter(|d| d.is_finite() && *d > 1.0 && *d < 7_200.0);
    let song_ms = response_duration
        .or((fallback_duration_sec > 0.0).then_some(fallback_duration_sec))
        .map(seconds_to_ms)
        .unwrap_or(0);

    let mut item = ProviderItem::new("unison");
    item.track_name = entry
        .get("song")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    item.artist_name = entry
        .get("artist")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    item.album_name = entry
        .get("album")
        .and_then(|v| v.as_str())
        .map(str::to_string);
    item.duration = response_duration;
    item.unison_credit = unison_credit_from(entry);

    match format.as_str() {
        "ttml" => apply_unison_ttml(&mut item, lyrics, &sync_raw, song_ms),
        "lrc" => apply_unison_lrc(&mut item, lyrics, &sync_raw, song_ms),
        "plain" => {
            item.sync_type = SYNC_PLAIN.to_string();
            item.plain_lyrics = Some(lyrics.to_string());
        }
        _ if lyrics.contains("<p") || lyrics.contains("<tt") => {
            apply_unison_ttml(&mut item, lyrics, &sync_raw, song_ms)
        }
        _ if has_lrc_timestamps(lyrics) => apply_unison_lrc(&mut item, lyrics, &sync_raw, song_ms),
        _ => {
            item.sync_type = SYNC_PLAIN.to_string();
            item.plain_lyrics = Some(lyrics.to_string());
        }
    }
    Some(item)
}

fn apply_unison_ttml(item: &mut ProviderItem, lyrics: &str, sync_raw: &str, song_ms: i32) {
    let mut lines = parse_ttml(lyrics);
    fill_missing_durations(&mut lines, song_ms);
    let lines = insert_instrumentals(lines, song_ms);
    let has_parts = lines.iter().any(|line| !line.parts.is_empty());
    item.sync_type = if has_parts || sync_raw == "richsync" {
        SYNC_WORD.to_string()
    } else {
        SYNC_LINE.to_string()
    };
    item.synced_lyrics = nonempty_owned(timed_lines_to_lrc(&lines));
    item.timed_lines = lines;
}

fn apply_unison_lrc(item: &mut ProviderItem, lyrics: &str, sync_raw: &str, song_ms: i32) {
    if !has_lrc_timestamps(lyrics) {
        item.sync_type = SYNC_PLAIN.to_string();
        item.plain_lyrics = Some(lyrics.to_string());
        return;
    }
    let lines = insert_instrumentals(parse_lrc_to_timed_lines(lyrics, song_ms), song_ms);
    item.sync_type = if sync_raw == "richsync" {
        SYNC_WORD.to_string()
    } else {
        SYNC_LINE.to_string()
    };
    let clean = timed_lines_to_lrc(&lines);
    item.synced_lyrics = if clean.trim().is_empty() {
        Some(lyrics.to_string())
    } else {
        Some(clean)
    };
    item.timed_lines = lines;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn provider(
        source: &str,
        sync: &str,
        title: &str,
        artist: &str,
        duration: f64,
        synced: Option<&str>,
        plain: Option<&str>,
    ) -> ProviderItem {
        ProviderItem {
            track_name: Some(title.to_string()),
            artist_name: Some(artist.to_string()),
            duration: Some(duration),
            synced_lyrics: synced.map(str::to_string),
            plain_lyrics: plain.map(str::to_string),
            sync_type: sync.to_string(),
            ..ProviderItem::new(source)
        }
    }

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
            provider(
                "lrclib",
                SYNC_PLAIN,
                "Song",
                "Artist",
                329.0,
                None,
                Some("plain"),
            ),
            provider(
                "lrclib",
                SYNC_LINE,
                "Song",
                "Artist",
                275.0,
                Some("[00:10.00] short"),
                None,
            ),
            provider(
                "netease",
                SYNC_LINE,
                "Song",
                "Artist",
                328.0,
                Some("[00:21.77] exact"),
                None,
            ),
            provider(
                "lrclib",
                SYNC_LINE,
                "Other Song",
                "Wrong Artist",
                328.2,
                Some("[00:01.00] wrong"),
                None,
            ),
        ];

        let best = pick_best_provider_match(items, "Song", "Artist", 328.2).expect("match");
        assert_eq!(best.duration, Some(328.0));
        assert!(best.synced_lyrics.unwrap().contains("exact"));
    }

    #[test]
    fn parses_yrc_word_parts_and_attaches_romanization_within_80ms() {
        let yrc = "\
[1000,800](1000,300,0)你(1300,500,0)好
[5000,400](5000,400,1)嘿
[0,1000](0,500,0)作(500,500,0)词：Someone
[9000,100](9000,100,0)纯音乐，请欣赏
[12000,100](12000,100,0){\"t\":0,\"c\":[{\"tx\":\"作词\"}]}
";
        let lines = parse_yrc(yrc);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].start_ms, 1000);
        assert_eq!(lines[0].dur_ms, 800);
        assert_eq!(lines[0].text, "你好");
        assert_eq!(lines[0].parts.len(), 2);
        assert_eq!(lines[0].parts[0].text, "你");
        assert_eq!(lines[0].parts[0].start_ms, 1000);
        assert_eq!(lines[0].parts[0].dur_ms, 300);
        assert!(!lines[0].parts[0].bg);
        assert_eq!(lines[0].parts[1].text, "好");
        assert!(lines[1].parts[0].bg);

        let mut with_yroma = lines.clone();
        let yroma = parse_roma_stamps("[1080,800](1080,300,0)ni(1380,500,0)hao");
        attach_romanization(&mut with_yroma, &yroma);
        assert_eq!(with_yroma[0].romanization.as_deref(), Some("nihao"));
        assert!(with_yroma[1].romanization.is_none());

        let mut too_far = lines.clone();
        let late = parse_roma_stamps("[1081,800](1081,800,0)nihao");
        attach_romanization(&mut too_far, &late);
        assert!(too_far[0].romanization.is_none());

        let lrc = "[00:01.00]你好\n[00:05.00]世界";
        let mut lrc_lines = parse_lrc_to_timed_lines(lrc, 10_000);
        let romalrc = parse_roma_stamps("[00:01.05]ni hao\n[00:08.00]too far");
        attach_romanization(&mut lrc_lines, &romalrc);
        assert_eq!(lrc_lines[0].romanization.as_deref(), Some("ni hao"));
        assert!(lrc_lines[1].romanization.is_none());

        let payload = serde_json::json!({
            "yrc": { "lyric": "[1000,500](1000,500,0)hello" },
            "yromalrc": { "lyric": "[2000,500](2000,500,0)missed" },
            "romalrc": { "lyric": "[00:01.50]hello" }
        });
        let item =
            netease_item_from_payload(None, None, None, Some(12.0), &payload).expect("netease");
        assert_eq!(item.sync_type, SYNC_WORD);
        assert_eq!(item.timed_lines[0].romanization.as_deref(), Some("hello"));
    }

    #[test]
    fn inserts_instrumental_gaps_over_5_seconds() {
        let lines = vec![
            lyric_line(0, 1_000, "a", Vec::new()),
            lyric_line(7_000, 1_000, "b", Vec::new()),
        ];
        let out = insert_instrumentals(lines, 20_000);
        assert!(
            out.iter()
                .any(|line| line.instrumental && line.start_ms == 1_000 && line.dur_ms == 6_000)
        );
        assert!(
            out.iter()
                .any(|line| line.instrumental && line.start_ms == 8_000 && line.dur_ms == 12_000)
        );
        assert_eq!(out.iter().filter(|line| line.instrumental).count(), 2);

        let exact = vec![
            lyric_line(0, 1_000, "a", Vec::new()),
            lyric_line(6_000, 1_000, "b", Vec::new()),
        ];
        let exact_out = insert_instrumentals(exact, 7_000);
        assert!(exact_out.iter().all(|line| !line.instrumental));

        let leading = vec![lyric_line(6_001, 1_000, "late", Vec::new())];
        let leading_out = insert_instrumentals(leading, 0);
        assert!(leading_out[0].instrumental);
        assert_eq!(leading_out[0].start_ms, 0);
        assert_eq!(leading_out[0].dur_ms, 6_001);
    }

    #[test]
    fn ranking_prefers_word_over_line_and_penalizes_duration_over_3s() {
        let word = provider(
            "unison",
            SYNC_WORD,
            "Song",
            "Artist",
            180.0,
            Some("[00:01.00]word"),
            None,
        );
        let line = provider(
            "lrclib",
            SYNC_LINE,
            "Song",
            "Artist",
            180.0,
            Some("[00:01.00]line"),
            None,
        );
        let plain = provider(
            "lrclib",
            SYNC_PLAIN,
            "Song",
            "Artist",
            180.0,
            None,
            Some("plain"),
        );
        let target = 180.0;
        let word_score = score_provider_item(&word, "Song", "Artist", target);
        let line_score = score_provider_item(&line, "Song", "Artist", target);
        let plain_score = score_provider_item(&plain, "Song", "Artist", target);
        assert!(word_score > line_score);
        assert!(line_score > plain_score);

        let word_within = provider(
            "unison",
            SYNC_WORD,
            "Song",
            "Artist",
            183.0,
            Some("[00:01.00]word"),
            None,
        );
        assert!(score_provider_item(&word_within, "Song", "Artist", target) > line_score);

        let word_off = provider(
            "unison",
            SYNC_WORD,
            "Song",
            "Artist",
            184.0,
            Some("[00:01.00]word"),
            None,
        );
        assert!(score_provider_item(&word_off, "Song", "Artist", target) < line_score);
        let best =
            pick_best_provider_match(vec![word_off, line], "Song", "Artist", target).expect("best");
        assert_eq!(best.sync_type, SYNC_LINE);
    }

    #[test]
    fn parses_unison_lrc_ttml_and_credit() {
        let lrc_json = serde_json::json!({
            "success": true,
            "data": {
                "videoId": "vid1",
                "song": "Song",
                "artist": "Artist",
                "lyrics": "[00:01.00]Hello\n[00:02.00]<00:02.00>He<00:02.20>llo",
                "format": "lrc",
                "syncType": "richsync",
                "submitter": { "displayName": "Ada", "keyId": "k1" }
            }
        });
        let items = provider_items_from_unison_value(&lrc_json, 10.0);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].sync_type, SYNC_WORD);
        assert_eq!(items[0].source, "unison");
        let credit = items[0].unison_credit.as_ref().expect("credit");
        assert_eq!(credit.video_id, "vid1");
        assert_eq!(credit.submitter_name.as_deref(), Some("Ada"));
        assert_eq!(credit.submitter_key_id.as_deref(), Some("k1"));
        assert!(
            items[0]
                .timed_lines
                .iter()
                .any(|line| line.parts.len() == 2)
        );
        let word_line = items[0]
            .timed_lines
            .iter()
            .find(|line| !line.parts.is_empty())
            .expect("parts");
        assert_eq!(word_line.parts[0].text, "He");
        assert_eq!(word_line.parts[0].start_ms, 2_000);
        assert_eq!(word_line.parts[1].text, "llo");
        assert_eq!(word_line.parts[1].start_ms, 2_200);

        let line_json = serde_json::json!({
            "data": {
                "videoId": "vid2",
                "song": "Song",
                "artist": "Artist",
                "lyrics": "[00:01.00]Hello",
                "format": "lrc",
                "syncType": "linesync",
                "submitter": { "displayName": "Bea", "keyId": "k2" }
            }
        });
        let line_items = provider_items_from_unison_value(&line_json, 0.0);
        assert_eq!(line_items[0].sync_type, SYNC_LINE);
        assert!(
            line_items[0]
                .timed_lines
                .iter()
                .all(|line| line.parts.is_empty())
        );
        assert_eq!(
            line_items[0].unison_credit.as_ref().unwrap().video_id,
            "vid2"
        );

        let ttml = r#"<div itunes:songPart="Verse"><p begin="0:01.000" end="0:02.000"><span begin="0:01.000" end="0:01.400">Hel</span> <span begin="0:01.400" end="0:02.000">lo</span></p></div>"#;
        let ttml_json = serde_json::json!({
            "data": {
                "videoId": "vid3",
                "song": "Shape",
                "artist": "Ed",
                "lyrics": ttml,
                "format": "ttml",
                "syncType": "richsync",
                "submitter": { "displayName": "Cara", "keyId": "k3" }
            }
        });
        let ttml_items = provider_items_from_unison_value(&ttml_json, 12.0);
        assert_eq!(ttml_items[0].sync_type, SYNC_WORD);
        assert_eq!(
            ttml_items[0]
                .unison_credit
                .as_ref()
                .unwrap()
                .submitter_name
                .as_deref(),
            Some("Cara")
        );
        let line = &ttml_items[0].timed_lines[0];
        assert_eq!(line.section.as_deref(), Some("Verse"));
        assert_eq!(line.start_ms, 1_000);
        assert_eq!(line.parts.len(), 2);
        assert_eq!(line.parts[0].text.trim(), "Hel");
        assert_eq!(line.parts[0].start_ms, 1_000);
        assert_eq!(line.parts[0].dur_ms, 400);
        assert!(!line.parts[0].bg);
        assert_eq!(line.parts[1].text, "lo");
        assert_eq!(line.parts[1].start_ms, 1_400);

        let bg = r#"<p begin="1.000" end="2.000"><span begin="1.000" end="1.400">Lead</span><span ttm:role="x-bg"><span begin="1.400" end="2.000">bg</span></span></p>"#;
        let bg_lines = parse_ttml(bg);
        assert!(bg_lines[0].parts[1].bg);
        assert_eq!(bg_lines[0].parts[1].text, "bg");

        let plain_json = serde_json::json!({
            "data": {
                "videoId": "vid4",
                "lyrics": "just words",
                "format": "plain",
                "syncType": "plain"
            }
        });
        let plain_items = provider_items_from_unison_value(&plain_json, 0.0);
        assert_eq!(plain_items[0].sync_type, SYNC_PLAIN);
        assert_eq!(plain_items[0].plain_lyrics.as_deref(), Some("just words"));
        assert!(plain_items[0].timed_lines.is_empty());
    }

    #[test]
    fn parses_lrclib_lyricsfile_words_and_enhanced_lrc() {
        let file = "\
lines:
- text: Hello there
  start_ms: 1000
  end_ms: 1800
  words:
  - text: 'Hello '
    start_ms: 1000
  - text: there
    start_ms: 1400
";
        let lines = parse_lyricsfile(file, 5_000);
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].parts.len(), 2);
        assert_eq!(lines[0].parts[0].text, "Hello ");
        assert_eq!(lines[0].parts[0].start_ms, 1_000);
        assert_eq!(lines[0].parts[1].start_ms, 1_400);
        assert!(lines[0].parts[0].dur_ms > 0);

        let enhanced = parse_lrc_to_timed_lines("[00:01.00]<00:01.00>Hel<00:01.40>lo", 5_000);
        assert_eq!(enhanced[0].parts.len(), 2);
        assert_eq!(enhanced[0].parts[0].text, "Hel");
        assert_eq!(enhanced[0].parts[1].text, "lo");
    }
}
