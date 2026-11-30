use std::path::Path;

use serde::{Deserialize, Serialize};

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

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct LrclibItem {
    track_name: Option<String>,
    artist_name: Option<String>,
    duration: Option<f64>,
    synced_lyrics: Option<String>,
    plain_lyrics: Option<String>,
}

pub fn clean_search_query(title: &str, artist: &str) -> String {
    let mut cleaned = title.to_string();
    for ch in ['「', '」', '『', '』', '【', '】', '"', '“', '”'] {
        cleaned = cleaned.replace(ch, " ");
    }

    // Remove bracketed noise like (Official Video) or [MV]
    let mut out = String::with_capacity(cleaned.len());
    let mut paren_depth = 0_u32;
    let mut bracket_depth = 0_u32;
    for ch in cleaned.chars() {
        match ch {
            '(' => paren_depth += 1,
            ')' => paren_depth = paren_depth.saturating_sub(1),
            '[' => bracket_depth += 1,
            ']' => bracket_depth = bracket_depth.saturating_sub(1),
            _ if paren_depth == 0 && bracket_depth == 0 => out.push(ch),
            _ => {}
        }
    }

    let title_clean = out.split_whitespace().collect::<Vec<_>>().join(" ");
    let artist_clean = artist.trim();
    if artist_clean.is_empty()
        || artist_clean.eq_ignore_ascii_case("YouTube")
        || title_clean.contains(artist_clean)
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

fn pick_best_lrclib_match(
    items: Vec<LrclibItem>,
    target_duration_sec: f64,
) -> Option<LrclibItem> {
    items.into_iter().max_by(|a, b| {
        let score = |item: &LrclibItem| -> f64 {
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
            let mut s = if has_synced { 100.0 } else { 20.0 };
            if target_duration_sec > 0.0
                && let Some(dur) = item.duration
            {
                let diff = (dur - target_duration_sec).abs();
                s -= diff.min(60.0) * 0.8;
            }
            s
        };
        score(a)
            .partial_cmp(&score(b))
            .unwrap_or(std::cmp::Ordering::Equal)
    })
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

    // Tier 1.2: LRCLIB open-source synced lyrics API
    let query = clean_search_query(title, artist);
    if query.is_empty() {
        return Err(KordoraError::InvalidInput(
            "Judul lagu kosong untuk pencarian lirik".to_string(),
        ));
    }

    let client = reqwest::Client::builder()
        .user_agent("Kordora/0.0.0 (https://github.com/SayMaven/kordora)")
        .build()
        .map_err(|e| KordoraError::InvalidInput(format!("HTTP client error: {e}")))?;

    let resp = client
        .get("https://lrclib.net/api/search")
        .query(&[("q", query.as_str())])
        .send()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menghubungi LRCLIB: {e}")))?;

    if !resp.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "LRCLIB mengembalikan status {}",
            resp.status()
        )));
    }

    let items: Vec<LrclibItem> = resp
        .json()
        .await
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal parse respons LRCLIB: {e}")))?;

    let target_sec = if duration_ms > 0 {
        duration_ms as f64 / 1000.0
    } else {
        0.0
    };

    let best = pick_best_lrclib_match(items, target_sec).ok_or_else(|| {
        KordoraError::NotFound(format!("Lirik untuk '{query}' tidak ditemukan di LRCLIB"))
    })?;

    Ok(LyricsFetchResult {
        source: "lrclib".to_string(),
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
    fn prefers_synced_lrclib_item_closest_to_duration() {
        let items = vec![
            LrclibItem {
                track_name: Some("Song".to_string()),
                artist_name: Some("Artist".to_string()),
                duration: Some(329.0),
                synced_lyrics: None,
                plain_lyrics: Some("plain".to_string()),
            },
            LrclibItem {
                track_name: Some("Song".to_string()),
                artist_name: Some("Artist".to_string()),
                duration: Some(275.0),
                synced_lyrics: Some("[00:10.00] short".to_string()),
                plain_lyrics: None,
            },
            LrclibItem {
                track_name: Some("Song".to_string()),
                artist_name: Some("Artist".to_string()),
                duration: Some(328.0),
                synced_lyrics: Some("[00:21.77] exact".to_string()),
                plain_lyrics: None,
            },
        ];

        let best = pick_best_lrclib_match(items, 328.2).expect("match");
        assert_eq!(best.duration, Some(328.0));
        assert!(best.synced_lyrics.unwrap().contains("exact"));
    }
}
