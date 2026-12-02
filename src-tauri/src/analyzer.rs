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
const ALIGN_SCRIPT: &str = include_str!("../python/align_lyrics.py");
const MANAGE_MODELS_SCRIPT: &str = include_str!("../python/manage_models.py");
const KARAOKE_SCRIPT: &str = include_str!("../python/separate_karaoke.py");

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstrumentalTrackResult {
    pub instrumental_path: String,
    pub cached: bool,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricAlignmentResult {
    pub synced_lrc: String,
    pub line_count: usize,
    pub model: String,
    pub used_vocal_stem: bool,
    pub language: String,
}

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

pub fn resolve_model_cache_dir(db: Option<&Database>, app_data_dir: &Path) -> PathBuf {
    if let Some(database) = db
        && let Ok(entries) = database.get_settings()
        && let Some(entry) = entries.into_iter().find(|e| e.key == "modelCacheDir")
        && let Ok(serde_json::Value::String(custom)) =
            serde_json::from_str::<serde_json::Value>(&entry.value_json)
    {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let preferred_d = PathBuf::from(r"D:\Kordora\models");
    if preferred_d.exists() {
        return preferred_d;
    }
    app_data_dir.join("models")
}

pub fn resolve_media_cache_dir(db: Option<&Database>, app_data_dir: &Path) -> PathBuf {
    if let Some(database) = db
        && let Ok(entries) = database.get_settings()
        && let Some(entry) = entries.into_iter().find(|e| e.key == "mediaCacheDir")
        && let Ok(serde_json::Value::String(custom)) =
            serde_json::from_str::<serde_json::Value>(&entry.value_json)
    {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    let preferred_d = PathBuf::from(r"D:\Kordora\media");
    if preferred_d.exists() {
        return preferred_d;
    }
    app_data_dir.join("media")
}

pub fn resolve_chord_engine(db: Option<&Database>) -> String {
    if let Some(database) = db
        && let Ok(entries) = database.get_settings()
        && let Some(entry) = entries.into_iter().find(|e| e.key == "chordEngine")
        && let Ok(serde_json::Value::String(engine)) =
            serde_json::from_str::<serde_json::Value>(&entry.value_json)
    {
        let trimmed = engine.trim();
        if matches!(
            trimmed,
            "auto" | "btc-transformer" | "crema-onnx" | "dsp-fallback"
        ) {
            return trimmed.to_string();
        }
    }
    "btc-transformer".to_string()
}

pub fn resolve_btc_voca(db: Option<&Database>) -> String {
    if let Some(database) = db
        && let Ok(entries) = database.get_settings()
        && let Some(entry) = entries.into_iter().find(|e| e.key == "btcVoca")
        && let Ok(serde_json::Value::String(voca)) =
            serde_json::from_str::<serde_json::Value>(&entry.value_json)
    {
        let trimmed = voca.trim();
        if trimmed == "small" || trimmed == "large" {
            return trimmed.to_string();
        }
    }
    "large".to_string()
}

fn run_python_script_with_progress(
    app: &AppHandle,
    app_data_dir: &Path,
    model_cache_dir: &Path,
    song_id: &str,
    script_name: &str,
    script_source: &str,
    args: &[String],
    event_name: &str,
) -> KordoraResult<Vec<u8>> {
    let bin_dir = app_data_dir.join("bin");
    std::fs::create_dir_all(&bin_dir)?;
    let script_path = bin_dir.join(script_name);
    std::fs::write(&script_path, script_source)?;

    let hf_dir = model_cache_dir.join("huggingface");
    let torch_dir = model_cache_dir.join("torch");
    let _ = std::fs::create_dir_all(&hf_dir);
    let _ = std::fs::create_dir_all(&torch_dir);

    let python_exe = resolve_python_executable(app_data_dir);
    let mut cmd = new_command(&python_exe.to_string_lossy());
    cmd.env("HF_HOME", &hf_dir);
    cmd.env("TORCH_HOME", &torch_dir);
    cmd.env("XDG_CACHE_HOME", model_cache_dir);
    cmd.env("KORDORA_CACHE_DIR", model_cache_dir);
    cmd.env("PYTHONUTF8", "1");
    cmd.env("PYTHONIOENCODING", "utf-8");
    let current_path = std::env::var_os("PATH").unwrap_or_default();
    let mut paths = std::env::split_paths(&current_path).collect::<Vec<_>>();
    paths.insert(0, bin_dir.clone());
    if let Ok(joined) = std::env::join_paths(paths) {
        cmd.env("PATH", joined);
    }
    cmd.arg(&script_path);
    for arg in args {
        cmd.arg(arg);
    }
    let mut child = cmd
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menjalankan Python sidecar: {e}")))?;

    let event = event_name.to_string();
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
                            .unwrap_or("processing")
                            .to_string();
                        let percent = v.get("percent").and_then(|x| x.as_u64()).unwrap_or(0) as u8;
                        let message = v
                            .get("message")
                            .and_then(|x| x.as_str())
                            .unwrap_or("")
                            .to_string();
                        let _ = app_clone.emit(
                            &event,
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
        .map_err(|e| KordoraError::InvalidInput(format!("Gagal menunggu Python sidecar: {e}")))?;
    let stderr_text = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    if !status.success() {
        let stdout_text = String::from_utf8_lossy(&stdout_buf);
        return Err(KordoraError::InvalidInput(format!(
            "Proses Python gagal: {} {}",
            stdout_text.trim(),
            stderr_text.trim()
        )));
    }

    Ok(stdout_buf)
}

pub fn run_python_analyzer(
    app: &AppHandle,
    app_data_dir: &Path,
    model_cache_dir: &Path,
    song_id: &str,
    audio_path: &Path,
    use_demucs: bool,
    preferred_engine: &str,
    btc_voca: &str,
) -> KordoraResult<AudioAnalysisResult> {
    if !audio_path.exists() {
        return Err(KordoraError::NotFound(format!(
            "File audio tidak ditemukan: {}",
            audio_path.display()
        )));
    }

    let mode_flag = if use_demucs { "--demucs" } else { "--no-demucs" }.to_string();
    let args = vec![
        audio_path.to_string_lossy().to_string(),
        mode_flag,
        "--engine".to_string(),
        preferred_engine.to_string(),
        "--btc-voca".to_string(),
        btc_voca.to_string(),
    ];
    let stdout_buf = run_python_script_with_progress(
        app,
        app_data_dir,
        model_cache_dir,
        song_id,
        "analyze_audio.py",
        ANALYZE_SCRIPT,
        &args,
        "analysis-progress",
    )?;

    let result: AudioAnalysisResult = serde_json::from_slice(&stdout_buf)?;
    Ok(result)
}

pub fn run_python_aligner(
    app: &AppHandle,
    app_data_dir: &Path,
    model_cache_dir: &Path,
    song_id: &str,
    audio_path: &Path,
    plain_lyrics: &str,
    model: &str,
    language: Option<&str>,
) -> KordoraResult<LyricAlignmentResult> {
    if !audio_path.exists() {
        return Err(KordoraError::NotFound(format!(
            "File audio tidak ditemukan: {}",
            audio_path.display()
        )));
    }
    if plain_lyrics.trim().is_empty() {
        return Err(KordoraError::InvalidInput(
            "Teks lirik polos tidak boleh kosong".to_string(),
        ));
    }
    let whisper_pt = model_cache_dir.join("whisper").join(format!("{model}.pt"));
    if !whisper_pt.is_file() {
        return Err(KordoraError::NotFound(format!(
            "MODEL_MISSING:whisper:{model}|Model Sinkronisasi Lirik (Whisper {model}) belum diunduh. Silakan unduh di Pengaturan → Mesin AI & Model."
        )));
    }

    let tmp_dir = app_data_dir.join("tmp");
    std::fs::create_dir_all(&tmp_dir)?;
    let lyrics_file = tmp_dir.join(format!("align_{song_id}.txt"));
    std::fs::write(&lyrics_file, plain_lyrics)?;

    let mut args = vec![
        audio_path.to_string_lossy().to_string(),
        lyrics_file.to_string_lossy().to_string(),
        "--model".to_string(),
        model.to_string(),
    ];
    if let Some(lang) = language.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("--language".to_string());
        args.push(lang.to_string());
    }

    let res = run_python_script_with_progress(
        app,
        app_data_dir,
        model_cache_dir,
        song_id,
        "align_lyrics.py",
        ALIGN_SCRIPT,
        &args,
        "lyric-align-progress",
    );
    let _ = std::fs::remove_file(&lyrics_file);
    let stdout_buf = res?;

    let result: LyricAlignmentResult = serde_json::from_slice(&stdout_buf)?;
    Ok(result)
}

pub fn run_python_model_download(
    app: &AppHandle,
    app_data_dir: &Path,
    model_cache_dir: &Path,
    model_key: &str,
) -> KordoraResult<()> {
    let args = vec!["download".to_string(), model_key.to_string()];
    run_python_script_with_progress(
        app,
        app_data_dir,
        model_cache_dir,
        model_key,
        "manage_models.py",
        MANAGE_MODELS_SCRIPT,
        &args,
        "model-download-progress",
    )?;
    Ok(())
}

pub fn run_python_karaoke_separation(
    app: &AppHandle,
    app_data_dir: &Path,
    model_cache_dir: &Path,
    song_id: &str,
    audio_path: &Path,
) -> KordoraResult<InstrumentalTrackResult> {
    if !audio_path.exists() {
        return Err(KordoraError::NotFound(format!(
            "File audio tidak ditemukan: {}",
            audio_path.display()
        )));
    }
    if let Some(parent) = audio_path.parent() {
        let cached = parent.join("stems").join("no_vocals.flac");
        if cached.exists()
            && cached.metadata().map(|m| m.len()).unwrap_or(0) > 10_000
        {
            return Ok(InstrumentalTrackResult {
                instrumental_path: cached.to_string_lossy().to_string(),
                cached: true,
            });
        }
    }

    let hf_snaps = model_cache_dir
        .join("huggingface")
        .join("hub")
        .join("models--adefossez--HTDemucs")
        .join("snapshots");
    let torch_ckpts = model_cache_dir.join("torch").join("hub").join("checkpoints");
    let demucs_ready = std::fs::read_dir(&hf_snaps)
        .map(|mut it| it.next().is_some())
        .unwrap_or(false)
        || std::fs::read_dir(&torch_ckpts)
            .map(|mut it| it.next().is_some())
            .unwrap_or(false);
    if !demucs_ready {
        return Err(KordoraError::NotFound(
            "MODEL_MISSING:demucs|Model Pemisah Vokal (Demucs htdemucs) belum diunduh. Silakan unduh di Pengaturan → Mesin AI & Model.".to_string(),
        ));
    }

    let args = vec![audio_path.to_string_lossy().to_string()];
    let stdout_buf = run_python_script_with_progress(
        app,
        app_data_dir,
        model_cache_dir,
        song_id,
        "separate_karaoke.py",
        KARAOKE_SCRIPT,
        &args,
        "karaoke-progress",
    )?;
    let result: InstrumentalTrackResult = serde_json::from_slice(&stdout_buf)?;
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

    let model_cache_dir = resolve_model_cache_dir(Some(db), app_data_dir);
    let preferred_engine = resolve_chord_engine(Some(db));
    let btc_voca = resolve_btc_voca(Some(db));
    let analysis = run_python_analyzer(
        app,
        app_data_dir,
        &model_cache_dir,
        song_id,
        Path::new(&existing.audio_path),
        use_demucs,
        &preferred_engine,
        &btc_voca,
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
        thumbnail_path: existing.thumbnail_path,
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
