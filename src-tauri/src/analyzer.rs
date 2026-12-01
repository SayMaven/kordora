use std::io::{BufRead, BufReader, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};

use crate::db::Database;
use crate::error::{KordoraError, KordoraResult};
use crate::models::{SaveSongInput, SongRecord};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const ANALYZE_SCRIPT: &str = include_str!("../python/analyze_audio.py");

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzedTimelineEvent {
    pub start: f64,
    pub end: f64,
    pub chord: String,
    pub beat: i64,
    pub confidence: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioAnalysisResult {
    #[serde(default)]
    pub demucs_used: bool,
    pub duration_sec: f64,
    pub bpm: f64,
    pub key: String,
    pub time_sig: String,
    pub timeline: Vec<AnalyzedTimelineEvent>,
}

fn new_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

fn resolve_python_executable(app_data_dir: &Path) -> PathBuf {
    let candidates = [
        app_data_dir.join("venv").join("Scripts").join("python.exe"),
        app_data_dir.join("venv").join("bin").join("python"),
        PathBuf::from("../.venv/Scripts/python.exe"),
        PathBuf::from(".venv/Scripts/python.exe"),
        PathBuf::from("../.venv/bin/python"),
        PathBuf::from(".venv/bin/python"),
    ];
    for candidate in candidates {
        if candidate.exists() {
            return candidate;
        }
    }
    PathBuf::from(if cfg!(target_os = "windows") {
        "python"
    } else {
        "python3"
    })
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalysisProgressEvent {
    pub song_id: String,
    pub stage: String,
    pub percent: u8,
    pub message: String,
}

pub fn run_python_analyzer(
    app: &AppHandle,
    app_data_dir: &Path,
    song_id: &str,
    audio_path: &Path,
    use_demucs: bool,
) -> KordoraResult<AudioAnalysisResult> {
    if !audio_path.exists() {
        return Err(KordoraError::NotFound(format!(
            "File audio tidak ditemukan: {}",
            audio_path.display()
        )));
    }

    let bin_dir = app_data_dir.join("bin");
    std::fs::create_dir_all(&bin_dir)?;
    let script_path = bin_dir.join("analyze_audio.py");
    std::fs::write(&script_path, ANALYZE_SCRIPT)?;

    let python_exe = resolve_python_executable(app_data_dir);
    let mode_flag = if use_demucs { "--demucs" } else { "--no-demucs" };
    let mut child = new_command(&python_exe.to_string_lossy())
        .arg(&script_path)
        .arg(audio_path)
        .arg(mode_flag)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menjalankan Python analyzer: {e}")))?;

    let stderr_handle = child.stderr.take().map(|stderr| {
        let app_clone = app.clone();
        let sid = song_id.to_string();
        std::thread::spawn(move || {
            let reader = BufReader::new(stderr);
            let mut rest = String::new();
            for line in reader.lines().map_while(Result::ok) {
                if let Some(json_str) = line.strip_prefix("PROGRESS:") {
                    if let Ok(v) = serde_json::from_str::<serde_json::Value>(json_str) {
                        let stage = v
                            .get("stage")
                            .and_then(|x| x.as_str())
                            .unwrap_or("analyzing")
                            .to_string();
                        let percent = v.get("percent").and_then(|x| x.as_u64()).unwrap_or(0) as u8;
                        let message = v
                            .get("message")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string();
                        let _ = app_clone.emit(
                            "analysis-progress",
                            AnalysisProgressEvent {
                                song_id: sid.clone(),
                                stage,
                                percent,
                                message,
                            },
                        );
                    }
                } else {
                    rest.push_str(&line);
                    rest.push('\n');
                }
            }
            rest
        })
    });

    let mut stdout_buf = Vec::new();
    if let Some(mut stdout) = child.stdout.take() {
        stdout.read_to_end(&mut stdout_buf)?;
    }

    let status = child
        .wait()
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menunggu Python analyzer: {e}")))?;
    let stderr_text = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    if !status.success() {
        let stdout_text = String::from_utf8_lossy(&stdout_buf);
        return Err(KordoraError::InvalidInput(format!(
            "Analisis audio gagal: {} {}",
            stdout_text.trim(),
            stderr_text.trim()
        )));
    }

    let result: AudioAnalysisResult = serde_json::from_slice(&stdout_buf)?;
    Ok(result)
}

pub fn build_sections_from_timeline(timeline: &[AnalyzedTimelineEvent]) -> serde_json::Value {
    let mut lines = Vec::new();
    for chunk in timeline.chunks(8) {
        let tokens: Vec<serde_json::Value> = chunk
            .iter()
            .map(|evt| {
                serde_json::json!({
                    "chord": evt.chord,
                    "lyric": ""
                })
            })
            .collect();
        lines.push(serde_json::json!({
            "start": chunk.first().map(|c| c.start).unwrap_or(0.0),
            "tokens": tokens
        }));
    }

    serde_json::json!([
        {
            "name": "Detected Progression",
            "instrumental": true,
            "lines": lines
        }
    ])
}

pub fn analyze_and_update_song(
    app: &AppHandle,
    db: &Database,
    app_data_dir: &Path,
    song_id: &str,
    use_demucs: bool,
) -> KordoraResult<SongRecord> {
    let existing = db.get_song(song_id)?;
    if existing.audio_path.trim().is_empty() {
        return Err(KordoraError::InvalidInput(
            "Lagu ini belum memiliki file audio lokal untuk dianalisis".to_string(),
        ));
    }

    let analysis = run_python_analyzer(
        app,
        app_data_dir,
        song_id,
        Path::new(&existing.audio_path),
        use_demucs,
    )?;

    let mut song_json: serde_json::Value = serde_json::from_str(&existing.song_json)?;
    if let Some(meta) = song_json.get_mut("meta").and_then(|m| m.as_object_mut()) {
        meta.insert("defaultKey".to_string(), serde_json::json!(analysis.key));
        meta.insert("defaultBpm".to_string(), serde_json::json!(analysis.bpm));
        meta.insert(
            "defaultTimeSig".to_string(),
            serde_json::json!(analysis.time_sig),
        );
    }
    song_json["tempoAndKeyMap"] = serde_json::json!([
        {
            "startTime": 0,
            "bpm": analysis.bpm,
            "timeSig": analysis.time_sig,
            "key": analysis.key
        }
    ]);
    song_json["timeline"] = serde_json::json!(
        analysis
            .timeline
            .iter()
            .map(|evt| serde_json::json!({
                "start": evt.start,
                "end": evt.end,
                "chord": evt.chord,
                "beat": evt.beat,
                "confidence": evt.confidence
            }))
            .collect::<Vec<_>>()
    );
    song_json["sections"] = build_sections_from_timeline(&analysis.timeline);

    let stems_dir = if analysis.demucs_used {
        Path::new(&existing.audio_path)
            .parent()
            .map(|p| p.join("stems").to_string_lossy().to_string())
            .unwrap_or(existing.stems_dir)
    } else {
        existing.stems_dir
    };

    let duration_ms = (analysis.duration_sec * 1000.0).round() as i64;
    let saved = db.save_song(&SaveSongInput {
        id: existing.id,
        title: existing.title,
        artist: existing.artist,
        default_key: analysis.key,
        default_bpm: analysis.bpm,
        default_time_sig: analysis.time_sig,
        capo: existing.capo,
        duration_ms: if duration_ms > 0 {
            duration_ms
        } else {
            existing.duration_ms
        },
        source_type: existing.source_type,
        source_url: existing.source_url,
        audio_path: existing.audio_path,
        audio_hash: existing.audio_hash,
        stems_dir,
        analysis_status: "done".to_string(),
        last_analyzed_at: Some("now".to_string()),
        song_json: serde_json::to_string(&song_json)?,
        lyrics_text: String::new(),
    })?;

    Ok(saved)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_timeline_into_eight_chord_phrases() {
        let timeline: Vec<AnalyzedTimelineEvent> = (0..10)
            .map(|i| AnalyzedTimelineEvent {
                start: i as f64 * 2.0,
                end: (i + 1) as f64 * 2.0,
                chord: "B".to_string(),
                beat: i * 2 + 1,
                confidence: 0.85,
            })
            .collect();

        let sections = build_sections_from_timeline(&timeline);
        let lines = sections[0]["lines"].as_array().expect("lines");
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0]["tokens"].as_array().expect("t0").len(), 8);
        assert_eq!(lines[1]["tokens"].as_array().expect("t1").len(), 2);
    }
}
