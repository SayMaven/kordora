use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::{Mutex, OnceLock};

use lindera::mode::Mode;
use lindera::segmenter::Segmenter;
use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Emitter};

use crate::error::{KordoraError, KordoraResult};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// lindera's prebuilt IPADIC dictionary matching `lindera = "7.4.2"`.
const IPADIC_DIR_NAME: &str = "lindera-ipadic-7.4.2";
const IPADIC_URL: &str =
    "https://github.com/lindera/lindera/releases/download/v7.4.2/lindera-ipadic-7.4.2.zip";
const IPADIC_SHA256: &str = "351e03fb1b03381e61c44166dfb1b6b496c016a69d8c261b2cfe19d3a30b6446";
const IPADIC_MAX_ZIP_BYTES: usize = 12 * 1024 * 1024;
const IPADIC_FILES: [&str; 10] = [
    "char_def.bin",
    "matrix.mtx",
    "dict.trie",
    "dict.valsidx",
    "dict.vals",
    "dict.wordsidx",
    "dict.words",
    "unk.bin",
    "metadata.json",
    "NOTICE.txt",
];

/// BSD-licensed UniDic subset (unidic-mecab 2.1.2) for rare kanji IPADIC has no reading for.
const UNIDIC_URL: &str =
    "https://raw.githubusercontent.com/grapedjuice/aeri/main/assets/japanese/unidic.tsv";
const MIN_UNIDIC_BYTES: usize = 100 * 1024;
const PROGRESS_EVENT: &str = "romanization-download-progress";
const PINYIN_PROGRESS_EVENT: &str = "pinyin-dict-progress";

/// MDBG CC-CEDICT (CC BY-SA). Updated periodically, so validate by size and
/// entry shape instead of a pinned checksum.
const CEDICT_URL: &str =
    "https://www.mdbg.net/chinese/export/cedict/cedict_1_0_ts_utf-8_mdbg.zip";
const CEDICT_FILE_NAME: &str = "cedict_ts.u8";
const MIN_CEDICT_BYTES: usize = 1024 * 1024;

const HANGUL_CHO: [&str; 19] = [
    "g", "kk", "n", "d", "tt", "r", "m", "b", "pp", "s", "ss", "", "j", "jj", "ch", "k", "t", "p",
    "h",
];
const HANGUL_JUNG: [&str; 21] = [
    "a", "ae", "ya", "yae", "eo", "e", "yeo", "ye", "o", "wa", "wae", "oe", "yo", "u", "wo", "we",
    "wi", "yu", "eu", "ui", "i",
];
const HANGUL_JONG: [&str; 28] = [
    "", "k", "k", "k", "n", "n", "n", "t", "l", "k", "m", "l", "l", "l", "l", "l", "m", "p", "p",
    "t", "t", "ng", "t", "t", "k", "t", "p", "t",
];
const HANGUL_LINK_STAY: [&str; 28] = [
    "", "", "", "k", "", "n", "n", "", "", "l", "l", "l", "l", "l", "l", "l", "", "", "p", "", "",
    "", "", "", "", "", "", "",
];
const HANGUL_LINK_CARRY: [&str; 28] = [
    "", "g", "kk", "s", "n", "j", "", "d", "r", "g", "m", "b", "s", "t", "p", "", "m", "b", "s",
    "s", "ss", "", "j", "ch", "k", "t", "p", "",
];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RomanizationDictStatus {
    pub installed: bool,
    pub path: String,
    pub size_bytes: u64,
    pub entry_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RomanizationProgressEvent {
    pub stage: String,
    pub percent: u8,
    pub message: String,
}

/// Whole-song CJK script. Kana anywhere forces Japanese so a kanji-only line
/// in a Japanese lyric (for example `愛`) is not treated as Mandarin.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ScriptMode {
    Japanese,
    Korean,
    Chinese,
    Other,
}

struct DictEntry {
    reading: String,
    kind: String,
}

struct DictLookup {
    map: HashMap<String, Vec<DictEntry>>,
    max_bytes: usize,
    max_chars: usize,
    first_chars: HashSet<char>,
}

#[derive(Default)]
struct CedictDict {
    map: HashMap<String, String>,
    proper_surfaces: HashSet<String>,
    max_chars: usize,
    first_chars: HashSet<char>,
}

struct HangulSyllable {
    cho: usize,
    jung: usize,
    jong: usize,
}

struct Mora {
    romaji: &'static str,
    consumed: usize,
}

#[derive(Debug)]
struct JaWord {
    surface: String,
    pos: (String, String),
    form: String,
    reading: Option<String>,
}

static SEGMENTER_CACHE: OnceLock<Mutex<Option<(PathBuf, Segmenter)>>> = OnceLock::new();
static CEDICT_CACHE: OnceLock<Mutex<Option<(PathBuf, CedictDict)>>> = OnceLock::new();

fn new_command(program: &str) -> Command {
    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new(program);
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }
    #[cfg(not(target_os = "windows"))]
    {
        Command::new(program)
    }
}

fn rom_dir(model_cache_dir: &Path) -> PathBuf {
    model_cache_dir.join("romanization")
}

fn ipadic_dir(model_cache_dir: &Path) -> PathBuf {
    rom_dir(model_cache_dir).join(IPADIC_DIR_NAME)
}

fn unidic_path(model_cache_dir: &Path) -> PathBuf {
    rom_dir(model_cache_dir).join("unidic.tsv")
}

fn cedict_path(model_cache_dir: &Path) -> PathBuf {
    rom_dir(model_cache_dir).join(CEDICT_FILE_NAME)
}

fn is_ipadic_complete(dir: &Path) -> bool {
    IPADIC_FILES.iter().all(|f| dir.join(f).is_file())
}

fn dir_size(dir: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return 0;
    };
    entries
        .flatten()
        .filter_map(|e| e.metadata().ok())
        .filter(|m| m.is_file())
        .map(|m| m.len())
        .sum()
}

pub fn dict_status(model_cache_dir: &Path) -> RomanizationDictStatus {
    let ipadic = ipadic_dir(model_cache_dir);
    let unidic = unidic_path(model_cache_dir);
    let ipadic_ok = is_ipadic_complete(&ipadic);
    let unidic_size = if unidic.is_file() {
        std::fs::metadata(&unidic).map(|m| m.len()).unwrap_or(0)
    } else {
        0
    };
    let size_bytes = (if ipadic_ok { dir_size(&ipadic) } else { 0 }) + unidic_size;
    let entry_count = if unidic.is_file() {
        count_dict_entries(&unidic)
    } else {
        0
    };
    RomanizationDictStatus {
        installed: ipadic_ok,
        path: if ipadic_ok {
            ipadic.to_string_lossy().to_string()
        } else {
            unidic.to_string_lossy().to_string()
        },
        size_bytes,
        entry_count,
    }
}

fn count_dict_entries(path: &Path) -> usize {
    let Ok(file) = std::fs::File::open(path) else {
        return 0;
    };
    BufReader::new(file)
        .lines()
        .filter(|line| match line {
            Ok(text) => is_dict_entry_line(text),
            Err(_) => false,
        })
        .count()
}

fn is_dict_entry_line(text: &str) -> bool {
    let trimmed = text.trim().trim_start_matches('\u{feff}').trim();
    !trimmed.is_empty() && !trimmed.starts_with('#')
}

fn to_hiragana(s: &str) -> String {
    s.chars()
        .map(|c| {
            if matches!(c as u32, 0x30A1..=0x30F6) {
                char::from_u32(c as u32 - 0x60).unwrap_or(c)
            } else {
                c
            }
        })
        .collect()
}

fn to_katakana(s: &str) -> String {
    s.chars()
        .map(|c| {
            if matches!(c as u32, 0x3041..=0x3096 | 0x309D..=0x309E) {
                char::from_u32(c as u32 + 0x60).unwrap_or(c)
            } else {
                c
            }
        })
        .collect()
}

fn load_dict(path: &Path) -> DictLookup {
    let mut map: HashMap<String, Vec<DictEntry>> = HashMap::new();
    let mut max_bytes = 0usize;
    let mut max_chars = 0usize;
    let mut first_chars = HashSet::new();
    let Ok(file) = std::fs::File::open(path) else {
        return DictLookup {
            map,
            max_bytes,
            max_chars,
            first_chars,
        };
    };
    for line in BufReader::new(file).lines().map_while(Result::ok) {
        let trimmed = line.trim().trim_start_matches('\u{feff}').trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split('\t');
        let Some(surface) = parts.next().map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let Some(reading) = parts.next().map(str::trim).filter(|s| !s.is_empty()) else {
            continue;
        };
        let kind = parts.next().map(str::trim).unwrap_or("n").to_string();
        let key = to_hiragana(surface);
        if let Some(first) = surface.chars().next() {
            first_chars.insert(first);
        }
        max_bytes = max_bytes.max(key.len());
        max_chars = max_chars.max(surface.chars().count());
        map.entry(key).or_default().push(DictEntry {
            reading: to_katakana(reading),
            kind,
        });
    }
    DictLookup {
        map,
        max_bytes,
        max_chars,
        first_chars,
    }
}

fn emit_progress(app: &AppHandle, stage: &str, percent: u8, message: impl Into<String>) {
    let _ = app.emit(
        PROGRESS_EVENT,
        RomanizationProgressEvent {
            stage: stage.to_string(),
            percent,
            message: message.into(),
        },
    );
}

fn extract_zip_archive(archive_path: &Path, extract_dir: &Path) -> KordoraResult<()> {
    let tar_ok = new_command("tar")
        .args([
            "-xf",
            &archive_path.to_string_lossy(),
            "-C",
            &extract_dir.to_string_lossy(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);

    if tar_ok {
        return Ok(());
    }

    #[cfg(target_os = "windows")]
    {
        let ps_script = format!(
            "Expand-Archive -Path '{}' -DestinationPath '{}' -Force",
            archive_path.to_string_lossy().replace('\'', "''"),
            extract_dir.to_string_lossy().replace('\'', "''")
        );
        let ps_ok = new_command("powershell")
            .args(["-NoProfile", "-Command", &ps_script])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ps_ok {
            return Ok(());
        }
        Err(KordoraError::InvalidInput(
            "Gagal mengekstrak arsip kamus IPADIC.".to_string(),
        ))
    }
    #[cfg(not(target_os = "windows"))]
    {
        // GNU tar on Linux cannot extract .zip archives; fall back to unzip, then python3 -m zipfile.
        let unzip_ok = new_command("unzip")
            .args([
                "-oq",
                &archive_path.to_string_lossy(),
                "-d",
                &extract_dir.to_string_lossy(),
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if unzip_ok {
            return Ok(());
        }

        let py_ok = new_command("python3")
            .args([
                "-m",
                "zipfile",
                "-e",
                &archive_path.to_string_lossy(),
                &extract_dir.to_string_lossy(),
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if py_ok {
            return Ok(());
        }

        Err(KordoraError::InvalidInput(
            "Gagal mengekstrak arsip kamus IPADIC. Pasang 'unzip' atau 'python3' lalu coba lagi."
                .to_string(),
        ))
    }
}

fn find_ipadic_root(extract_dir: &Path) -> Option<PathBuf> {
    if is_ipadic_complete(extract_dir) {
        return Some(extract_dir.to_path_buf());
    }
    let nested = extract_dir.join("lindera-ipadic");
    if is_ipadic_complete(&nested) {
        return Some(nested);
    }
    for entry in std::fs::read_dir(extract_dir).ok()?.flatten() {
        let path = entry.path();
        if path.is_dir() && is_ipadic_complete(&path) {
            return Some(path);
        }
    }
    None
}

pub async fn download_dict(
    app: &AppHandle,
    model_cache_dir: &Path,
) -> KordoraResult<RomanizationDictStatus> {
    emit_progress(
        app,
        "start",
        5,
        "Preparing Japanese dictionary download (IPADIC + UniDic)...",
    );
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .user_agent("Kordora/0.2 (https://github.com/SayMaven/kordora)")
        .build()
        .map_err(|err| KordoraError::InvalidInput(format!("HTTP client error: {err}")))?;

    let base_dir = rom_dir(model_cache_dir);
    std::fs::create_dir_all(&base_dir)?;

    // 1. Download Lindera IPADIC (~10.5 MB zip, 47 MB unpacked)
    emit_progress(app, "download", 15, "Downloading IPADIC dictionary (~10.5 MB)...");
    let ipadic_resp = client
        .get(IPADIC_URL)
        .send()
        .await
        .map_err(|err| KordoraError::InvalidInput(format!("Gagal mengunduh IPADIC: {err}")))?;
    if !ipadic_resp.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "Gagal mengunduh IPADIC (HTTP {})",
            ipadic_resp.status()
        )));
    }
    let zip_bytes = ipadic_resp
        .bytes()
        .await
        .map_err(|err| KordoraError::InvalidInput(format!("Gagal membaca unduhan IPADIC: {err}")))?;
    if zip_bytes.len() > IPADIC_MAX_ZIP_BYTES || zip_bytes.len() < 1024 * 1024 {
        return Err(KordoraError::InvalidInput(
            "Ukuran file IPADIC tidak valid.".to_string(),
        ));
    }

    emit_progress(app, "verify", 50, "Verifying IPADIC SHA-256 checksum...");
    let got_sha = format!("{:x}", Sha256::digest(&zip_bytes));
    if got_sha != IPADIC_SHA256 {
        return Err(KordoraError::InvalidInput(format!(
            "Checksum IPADIC tidak cocok: {got_sha}"
        )));
    }

    emit_progress(app, "extract", 65, "Extracting IPADIC dictionary...");
    let zip_path = base_dir.join("lindera-ipadic.zip");
    let extract_dir = base_dir.join(".ipadic-extract");
    let _ = std::fs::remove_dir_all(&extract_dir);
    std::fs::create_dir_all(&extract_dir)?;
    std::fs::write(&zip_path, &zip_bytes)?;

    let extract_res = extract_zip_archive(&zip_path, &extract_dir);
    let _ = std::fs::remove_file(&zip_path);
    if let Err(err) = extract_res {
        let _ = std::fs::remove_dir_all(&extract_dir);
        return Err(err);
    }

    let found_root = find_ipadic_root(&extract_dir).ok_or_else(|| {
        let _ = std::fs::remove_dir_all(&extract_dir);
        KordoraError::InvalidInput("File kamus IPADIC tidak lengkap di dalam arsip.".to_string())
    })?;

    let target_ipadic = ipadic_dir(model_cache_dir);
    let part_dir = base_dir.join(format!("{IPADIC_DIR_NAME}.part"));
    let _ = std::fs::remove_dir_all(&part_dir);
    std::fs::create_dir_all(&part_dir)?;
    for f in IPADIC_FILES {
        std::fs::copy(found_root.join(f), part_dir.join(f))?;
    }
    let _ = std::fs::remove_dir_all(&extract_dir);
    if target_ipadic.exists() {
        let _ = std::fs::remove_dir_all(&target_ipadic);
    }
    std::fs::rename(&part_dir, &target_ipadic)?;

    // Invalidate cached segmenter so new dictionary loads immediately
    if let Some(cache) = SEGMENTER_CACHE.get()
        && let Ok(mut guard) = cache.lock()
    {
        *guard = None;
    }

    // 2. Download UniDic supplement (~0.6 MB) for rare kanji IPADIC lacks
    emit_progress(app, "unidic", 82, "Downloading UniDic supplement (~0.6 MB)...");
    if let Ok(resp) = client
        .get(UNIDIC_URL)
        .header("Accept-Encoding", "identity")
        .send()
        .await
        && resp.status().is_success()
        && let Ok(bytes) = resp.bytes().await
        && validate_dict_bytes(&bytes).is_ok()
    {
        let _ = write_dict_atomic(&unidic_path(model_cache_dir), &bytes);
    }

    emit_progress(app, "done", 100, "Japanese romanization dictionary ready.");
    Ok(dict_status(model_cache_dir))
}

fn validate_dict_bytes(bytes: &[u8]) -> KordoraResult<()> {
    if bytes.len() <= MIN_UNIDIC_BYTES {
        return Err(KordoraError::InvalidInput(
            "File kamus romanisasi tidak valid atau terlalu kecil".to_string(),
        ));
    }
    if std::str::from_utf8(bytes).is_err() || !bytes.contains(&b'\t') {
        return Err(KordoraError::InvalidInput(
            "File kamus romanisasi tidak valid atau korup".to_string(),
        ));
    }
    Ok(())
}

fn write_dict_atomic(path: &Path, bytes: &[u8]) -> KordoraResult<()> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let tmp = path.with_extension("tsv.tmp");
    std::fs::write(&tmp, bytes)?;
    if let Err(err) = replace_file(&tmp, path) {
        let _ = std::fs::remove_file(&tmp);
        return Err(err);
    }
    Ok(())
}

fn replace_file(tmp: &Path, dest: &Path) -> KordoraResult<()> {
    if !dest.exists() {
        std::fs::rename(tmp, dest)?;
        return Ok(());
    }
    let backup = dest.with_extension("tsv.bak");
    let _ = std::fs::remove_file(&backup);
    std::fs::rename(dest, &backup)?;
    if let Err(err) = std::fs::rename(tmp, dest) {
        let _ = std::fs::rename(&backup, dest);
        return Err(err.into());
    }
    let _ = std::fs::remove_file(&backup);
    Ok(())
}

pub fn delete_dict(model_cache_dir: &Path) -> KordoraResult<RomanizationDictStatus> {
    if let Some(cache) = SEGMENTER_CACHE.get()
        && let Ok(mut guard) = cache.lock()
    {
        *guard = None;
    }
    let ipadic = ipadic_dir(model_cache_dir);
    if ipadic.is_dir() {
        std::fs::remove_dir_all(&ipadic)?;
    }
    let unidic = unidic_path(model_cache_dir);
    if unidic.is_file() {
        std::fs::remove_file(&unidic)?;
    }
    Ok(dict_status(model_cache_dir))
}

fn emit_pinyin_progress(app: &AppHandle, stage: &str, percent: u8, message: impl Into<String>) {
    let _ = app.emit(
        PINYIN_PROGRESS_EVENT,
        RomanizationProgressEvent {
            stage: stage.to_string(),
            percent,
            message: message.into(),
        },
    );
}

fn clear_cedict_cache() {
    if let Some(cache) = CEDICT_CACHE.get()
        && let Ok(mut guard) = cache.lock()
    {
        *guard = None;
    }
}

fn cedict_file_ready(path: &Path) -> bool {
    std::fs::metadata(path)
        .map(|meta| meta.is_file() && meta.len() >= MIN_CEDICT_BYTES as u64)
        .unwrap_or(false)
}

pub fn pinyin_dict_status(model_cache_dir: &Path) -> RomanizationDictStatus {
    let path = cedict_path(model_cache_dir);
    let size_bytes = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
    let entry_count = if path.is_file() {
        count_cedict_entries(&path)
    } else {
        0
    };
    RomanizationDictStatus {
        installed: path.is_file() && size_bytes >= MIN_CEDICT_BYTES as u64 && entry_count > 0,
        path: path.to_string_lossy().to_string(),
        size_bytes,
        entry_count,
    }
}

fn count_cedict_entries(path: &Path) -> usize {
    let Ok(file) = std::fs::File::open(path) else {
        return 0;
    };
    BufReader::new(file)
        .lines()
        .filter(|line| match line {
            Ok(text) => is_cedict_entry_line(text),
            Err(_) => false,
        })
        .count()
}

fn is_cedict_entry_line(text: &str) -> bool {
    let trimmed = text.trim().trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return false;
    }
    let Some(start) = trimmed.find(" [") else {
        return false;
    };
    let after = &trimmed[start + 2..];
    let Some(end) = after.find(']') else {
        return false;
    };
    !trimmed[..start].trim().is_empty() && !after[..end].trim().is_empty()
}

pub fn detect_script_mode(lines: &[String]) -> ScriptMode {
    script_mode_from_chars(lines.iter().flat_map(|line| line.chars()))
}

fn detect_script_mode_tokens(lines: &[Vec<String>]) -> ScriptMode {
    script_mode_from_chars(lines.iter().flat_map(|line| line.iter().flat_map(|tok| tok.chars())))
}

fn script_mode_from_chars(chars: impl Iterator<Item = char>) -> ScriptMode {
    let mut hangul = false;
    let mut hanzi = false;
    for ch in chars {
        if is_japanese_kana(ch) {
            return ScriptMode::Japanese;
        }
        if is_hangul_syllable(ch) {
            hangul = true;
        } else if is_kanji_like(ch) {
            hanzi = true;
        }
    }
    if hangul {
        ScriptMode::Korean
    } else if hanzi {
        ScriptMode::Chinese
    } else {
        ScriptMode::Other
    }
}

fn with_cedict<T>(model_cache_dir: &Path, f: impl FnOnce(Option<&CedictDict>) -> T) -> T {
    let path = cedict_path(model_cache_dir);
    if !cedict_file_ready(&path) {
        return f(None);
    }
    let cache = CEDICT_CACHE.get_or_init(|| Mutex::new(None));
    let Ok(mut guard) = cache.lock() else {
        return f(None);
    };
    let stale = guard.as_ref().is_none_or(|(cached, _)| cached != &path);
    if stale {
        let loaded = load_cedict_file(&path);
        *guard = Some((path, loaded));
    }
    match guard.as_ref() {
        Some((_, dict)) if !dict.map.is_empty() => f(Some(dict)),
        _ => f(None),
    }
}

fn load_cedict_file(path: &Path) -> CedictDict {
    let mut dict = CedictDict::default();
    let Ok(file) = std::fs::File::open(path) else {
        return dict;
    };
    for line in BufReader::new(file).lines() {
        let Ok(line) = line else {
            continue;
        };
        ingest_cedict_line(&mut dict, &line);
    }
    // Override rare archaic single-char readings that sort ahead of common lyrics readings in CC-CEDICT.
    for (surface, pinyin) in [("合", "hé"), ("合声", "hé shēng")] {
        insert_cedict_surface(&mut dict, surface, pinyin, false);
        dict.map.insert(surface.to_string(), pinyin.to_string());
    }
    dict
}

fn ingest_cedict_line(dict: &mut CedictDict, line: &str) {
    let Some((trad, simp, pinyin)) = parse_cedict_line(line) else {
        return;
    };
    let is_proper = pinyin
        .chars()
        .next()
        .is_some_and(|c| c.is_ascii_uppercase());
    let marked = numbered_pinyin_to_tone_marks(&pinyin).to_lowercase();
    if marked.is_empty() {
        return;
    }
    insert_cedict_surface(dict, &trad, &marked, is_proper);
    if simp != trad {
        insert_cedict_surface(dict, &simp, &marked, is_proper);
    }
}

fn parse_cedict_line(line: &str) -> Option<(String, String, String)> {
    let trimmed = line.trim().trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }
    let start = trimmed.find(" [")?;
    let after = &trimmed[start + 2..];
    let end = after.find(']')?;
    let pinyin = after[..end].trim();
    if pinyin.is_empty() {
        return None;
    }
    let mut parts = trimmed[..start].split_whitespace();
    let trad = parts.next()?;
    let simp = parts.next().unwrap_or(trad);
    Some((trad.to_string(), simp.to_string(), pinyin.to_string()))
}

fn insert_cedict_surface(dict: &mut CedictDict, surface: &str, pinyin: &str, is_proper: bool) {
    if surface.is_empty() || pinyin.is_empty() {
        return;
    }
    // Skip non-Hanzi symbols such as Bopomofo/Zhuyin (`ㄧ`) that appear in CC-CEDICT.
    if !surface.chars().any(is_kanji_like) {
        return;
    }
    if dict.map.contains_key(surface) {
        if !is_proper && dict.proper_surfaces.remove(surface) {
            dict.map.insert(surface.to_string(), pinyin.to_string());
        }
        return;
    }
    if let Some(first) = surface.chars().next() {
        dict.first_chars.insert(first);
    }
    dict.max_chars = dict.max_chars.max(surface.chars().count());
    dict.map.insert(surface.to_string(), pinyin.to_string());
    if is_proper {
        dict.proper_surfaces.insert(surface.to_string());
    }
}

impl CedictDict {
    fn longest_match<'a>(&'a self, chars: &[char], start: usize) -> Option<(usize, &'a str)> {
        if self.max_chars == 0 || start >= chars.len() || !self.first_chars.contains(&chars[start])
        {
            return None;
        }
        let limit = self.max_chars.min(chars.len() - start);
        let mut buffer = String::new();
        let mut best: Option<(usize, &'a str)> = None;
        for len in 1..=limit {
            buffer.push(chars[start + len - 1]);
            if let Some(py) = self.map.get(&buffer) {
                best = Some((len, py.as_str()));
            }
        }
        best
    }
}

/// `pin1 yin1` -> `pīn yīn`. Tone 5 is neutral. `u:` and `v` are ü.
fn numbered_pinyin_to_tone_marks(pinyin: &str) -> String {
    pinyin
        .split_whitespace()
        .map(syllable_to_tone_marks)
        .filter(|syl| !syl.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn syllable_to_tone_marks(raw: &str) -> String {
    let normalized = normalize_pinyin_umlaut(raw);
    let mut chars: Vec<char> = normalized.chars().collect();
    let tone = chars
        .last()
        .and_then(|c| c.to_digit(10))
        .filter(|d| (1..=5).contains(d))
        .unwrap_or(0);
    if tone > 0 {
        chars.pop();
    }
    if chars.is_empty() || tone == 0 || tone == 5 {
        return chars.into_iter().collect();
    }
    apply_tone_mark(&chars, tone as u8)
}

fn normalize_pinyin_umlaut(syl: &str) -> String {
    let chars: Vec<char> = syl.chars().collect();
    let mut out = String::with_capacity(syl.len());
    let mut i = 0;
    while i < chars.len() {
        match chars[i] {
            'u' | 'U' if chars.get(i + 1) == Some(&':') => {
                out.push(if chars[i] == 'U' { 'Ü' } else { 'ü' });
                i += 2;
            }
            'v' => {
                out.push('ü');
                i += 1;
            }
            'V' => {
                out.push('Ü');
                i += 1;
            }
            c => {
                out.push(c);
                i += 1;
            }
        }
    }
    out
}

fn apply_tone_mark(chars: &[char], tone: u8) -> String {
    let Some(idx) = tone_vowel_index(chars) else {
        return chars.iter().collect();
    };
    let Some(marked) = tone_marked_vowel(chars[idx], tone) else {
        return chars.iter().collect();
    };
    chars
        .iter()
        .enumerate()
        .map(|(i, &c)| if i == idx { marked } else { c })
        .collect()
}

/// a/e win, then o in `ou`, otherwise the last vowel (`ui`/`iu`/`uo`).
fn tone_vowel_index(chars: &[char]) -> Option<usize> {
    if let Some(i) = chars.iter().position(|c| c.eq_ignore_ascii_case(&'a')) {
        return Some(i);
    }
    if let Some(i) = chars.iter().position(|c| c.eq_ignore_ascii_case(&'e')) {
        return Some(i);
    }
    if let Some(i) = chars.windows(2).position(|pair| {
        pair[0].eq_ignore_ascii_case(&'o') && pair[1].eq_ignore_ascii_case(&'u')
    }) {
        return Some(i);
    }
    chars.iter().rposition(|c| is_pinyin_vowel(*c))
}

fn is_pinyin_vowel(c: char) -> bool {
    matches!(
        c,
        'a' | 'e' | 'i' | 'o' | 'u' | 'ü' | 'A' | 'E' | 'I' | 'O' | 'U' | 'Ü'
    )
}

fn tone_marked_vowel(vowel: char, tone: u8) -> Option<char> {
    let marks: &[char] = match vowel {
        'a' => &['ā', 'á', 'ǎ', 'à'],
        'e' => &['ē', 'é', 'ě', 'è'],
        'i' => &['ī', 'í', 'ǐ', 'ì'],
        'o' => &['ō', 'ó', 'ǒ', 'ò'],
        'u' => &['ū', 'ú', 'ǔ', 'ù'],
        'ü' => &['ǖ', 'ǘ', 'ǚ', 'ǜ'],
        'A' => &['Ā', 'Á', 'Ǎ', 'À'],
        'E' => &['Ē', 'É', 'Ě', 'È'],
        'I' => &['Ī', 'Í', 'Ǐ', 'Ì'],
        'O' => &['Ō', 'Ó', 'Ǒ', 'Ò'],
        'U' => &['Ū', 'Ú', 'Ǔ', 'Ù'],
        'Ü' => &['Ǖ', 'Ǘ', 'Ǚ', 'Ǜ'],
        _ => return None,
    };
    let index = usize::from(tone.checked_sub(1)?);
    marks.get(index).copied()
}

fn usable_cedict(dict: Option<&CedictDict>) -> Option<&CedictDict> {
    dict.filter(|d| !d.map.is_empty())
}

fn romanize_chinese_line(line: &str, dict: Option<&CedictDict>) -> String {
    if !line.chars().any(is_kanji_like) {
        return String::new();
    }
    let Some(dict) = usable_cedict(dict) else {
        return line.trim().to_string();
    };
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        if is_kanji_like(chars[i]) {
            let start = i;
            i += 1;
            while i < chars.len() && is_kanji_like(chars[i]) {
                i += 1;
            }
            push_separated(&mut out, &pinyin_for_hanzi_run(&chars[start..i], dict));
            continue;
        }
        push_chinese_other(&mut out, chars[i]);
        i += 1;
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn pinyin_for_hanzi_run(chars: &[char], dict: &CedictDict) -> String {
    let mut parts = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        if let Some((len, py)) = dict.longest_match(chars, i) {
            parts.push(py.to_string());
            i += len;
            continue;
        }
        let start = i;
        i += 1;
        while i < chars.len() && dict.longest_match(chars, i).is_none() {
            i += 1;
        }
        parts.push(chars[start..i].iter().collect());
    }
    parts.join(" ")
}

fn push_separated(out: &mut String, text: &str) {
    if text.is_empty() {
        return;
    }
    if out.chars().last().is_some_and(|c| !c.is_whitespace()) {
        out.push(' ');
    }
    out.push_str(text);
}

fn push_chinese_other(out: &mut String, ch: char) {
    match ch {
        '，' | '、' => out.push_str(", "),
        '。' => out.push_str(". "),
        '！' => out.push_str("! "),
        '？' => out.push_str("? "),
        '「' | '」' | '『' | '』' => out.push('"'),
        '【' => out.push('['),
        '】' => out.push(']'),
        '・' => out.push(' '),
        '〜' | '～' => out.push('~'),
        '　' => out.push(' '),
        c => out.push(c),
    }
}

fn romanize_chinese_tokens(tokens: &[String], dict: Option<&CedictDict>) -> Vec<String> {
    if tokens.is_empty() {
        return Vec::new();
    }
    if !tokens.iter().any(|tok| tok.chars().any(is_kanji_like)) {
        return vec![String::new(); tokens.len()];
    }
    let Some(dict) = usable_cedict(dict) else {
        return tokens
            .iter()
            .map(|tok| {
                if tok.chars().any(is_kanji_like) {
                    tok.clone()
                } else {
                    String::new()
                }
            })
            .collect();
    };

    let mut full = String::new();
    let mut ranges = Vec::with_capacity(tokens.len());
    for tok in tokens {
        let start = full.len();
        full.push_str(tok);
        ranges.push((start, full.len()));
    }
    let mut out = vec![String::new(); tokens.len()];
    let chars: Vec<(usize, char)> = full.char_indices().collect();
    let mut i = 0;
    while i < chars.len() {
        if !is_kanji_like(chars[i].1) {
            i += 1;
            continue;
        }
        let start_i = i;
        i += 1;
        while i < chars.len() && is_kanji_like(chars[i].1) {
            i += 1;
        }
        apply_cedict_span(&mut out, &ranges, &chars[start_i..i], dict);
    }
    out.into_iter().map(|s| s.trim().to_string()).collect()
}

fn apply_cedict_span(
    out: &mut [String],
    ranges: &[(usize, usize)],
    chars: &[(usize, char)],
    dict: &CedictDict,
) {
    let surfaces: Vec<char> = chars.iter().map(|(_, c)| *c).collect();
    let mut i = 0;
    while i < surfaces.len() {
        if let Some((len, py)) = dict.longest_match(&surfaces, i) {
            let syllables: Vec<&str> = py.split_whitespace().collect();
            let slice = &chars[i..i + len];
            if syllables.len() == slice.len() {
                for (syl, (byte_start, _)) in syllables.iter().zip(slice) {
                    append_to_token_at(out, ranges, *byte_start, syl);
                }
            } else {
                let byte_start = slice[0].0;
                let byte_end = slice
                    .last()
                    .map(|(b, c)| b + c.len_utf8())
                    .unwrap_or(byte_start);
                distribute_pinyin_syllables(out, ranges, byte_start, byte_end, &syllables);
            }
            i += len;
            continue;
        }
        let (byte_start, ch) = chars[i];
        append_to_token_at(out, ranges, byte_start, &ch.to_string());
        i += 1;
    }
}

fn append_to_token_at(
    out: &mut [String],
    ranges: &[(usize, usize)],
    byte_start: usize,
    text: &str,
) {
    let Some(idx) = ranges
        .iter()
        .position(|&(start, end)| byte_start >= start && byte_start < end)
    else {
        return;
    };
    append_to_token(out, idx, text);
}

fn append_to_token(out: &mut [String], idx: usize, text: &str) {
    let text = text.trim();
    if text.is_empty() || idx >= out.len() {
        return;
    }
    if !out[idx].is_empty() && !out[idx].ends_with(' ') {
        out[idx].push(' ');
    }
    out[idx].push_str(text);
}

fn distribute_pinyin_syllables(
    out: &mut [String],
    ranges: &[(usize, usize)],
    byte_start: usize,
    byte_end: usize,
    syllables: &[&str],
) {
    if syllables.is_empty() || byte_end <= byte_start {
        return;
    }
    let overlapping: Vec<(usize, usize)> = ranges
        .iter()
        .enumerate()
        .filter_map(|(idx, &(start, end))| {
            let overlap = end.min(byte_end).saturating_sub(start.max(byte_start));
            if overlap > 0 {
                Some((idx, overlap))
            } else {
                None
            }
        })
        .collect();
    if overlapping.is_empty() {
        return;
    }
    if overlapping.len() == 1 || syllables.len() == 1 {
        append_to_token(out, overlapping[0].0, &syllables.join(" "));
        return;
    }
    let total_bytes = overlapping.iter().map(|(_, n)| *n).sum::<usize>().max(1);
    let mut cursor = 0usize;
    let mut acc = 0usize;
    for (pos, &(idx, weight)) in overlapping.iter().enumerate() {
        acc += weight;
        let end = if pos + 1 == overlapping.len() {
            syllables.len()
        } else {
            (acc * syllables.len() / total_bytes).clamp(cursor, syllables.len())
        };
        if end > cursor {
            append_to_token(out, idx, &syllables[cursor..end].join(" "));
            cursor = end;
        }
    }
    if cursor < syllables.len()
        && let Some(&(idx, _)) = overlapping.last()
    {
        append_to_token(out, idx, &syllables[cursor..].join(" "));
    }
}

fn find_cedict_file(dir: &Path) -> Option<PathBuf> {
    let mut fallback = None;
    let mut stack = vec![(dir.to_path_buf(), 0usize)];
    while let Some((current, depth)) = stack.pop() {
        let preferred = current.join(CEDICT_FILE_NAME);
        if preferred.is_file() {
            return Some(preferred);
        }
        if depth >= 3 {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(&current) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                stack.push((path, depth + 1));
                continue;
            }
            if fallback.is_none()
                && path
                    .extension()
                    .and_then(|ext| ext.to_str())
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("u8"))
            {
                fallback = Some(path);
            }
        }
    }
    fallback
}

fn validate_cedict_file(path: &Path) -> KordoraResult<()> {
    let meta = std::fs::metadata(path)?;
    if !meta.is_file() || meta.len() < MIN_CEDICT_BYTES as u64 {
        return Err(KordoraError::InvalidInput(
            "File CC-CEDICT tidak valid atau terlalu kecil.".to_string(),
        ));
    }
    let file = std::fs::File::open(path)?;
    let valid = BufReader::new(file)
        .lines()
        .any(|line| line.is_ok_and(|text| is_cedict_entry_line(&text)));
    if !valid {
        return Err(KordoraError::InvalidInput(
            "File CC-CEDICT tidak berisi entri yang valid.".to_string(),
        ));
    }
    Ok(())
}

fn install_cedict_file(src: &Path, dest: &Path) -> KordoraResult<()> {
    if let Some(parent) = dest.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let part = dest.with_file_name(format!("{CEDICT_FILE_NAME}.part"));
    let backup = dest.with_file_name(format!("{CEDICT_FILE_NAME}.bak"));
    std::fs::copy(src, &part)?;
    if !dest.exists() {
        if let Err(err) = std::fs::rename(&part, dest) {
            let _ = std::fs::remove_file(&part);
            return Err(err.into());
        }
        return Ok(());
    }
    let _ = std::fs::remove_file(&backup);
    if let Err(err) = std::fs::rename(dest, &backup) {
        let _ = std::fs::remove_file(&part);
        return Err(err.into());
    }
    if let Err(err) = std::fs::rename(&part, dest) {
        let _ = std::fs::rename(&backup, dest);
        return Err(err.into());
    }
    let _ = std::fs::remove_file(&backup);
    Ok(())
}

pub async fn download_pinyin_dict(
    app: &AppHandle,
    model_cache_dir: &Path,
) -> KordoraResult<RomanizationDictStatus> {
    emit_pinyin_progress(app, "start", 5, "Preparing CC-CEDICT download...");
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .user_agent("Kordora/0.2 (https://github.com/SayMaven/kordora)")
        .build()
        .map_err(|err| KordoraError::InvalidInput(format!("HTTP client error: {err}")))?;

    emit_pinyin_progress(app, "download", 20, "Downloading CC-CEDICT dictionary...");
    let resp = client
        .get(CEDICT_URL)
        .header("Accept-Encoding", "identity")
        .send()
        .await
        .map_err(|err| KordoraError::InvalidInput(format!("Gagal mengunduh CC-CEDICT: {err}")))?;
    if !resp.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "Gagal mengunduh CC-CEDICT (HTTP {})",
            resp.status()
        )));
    }
    let zip_bytes = resp.bytes().await.map_err(|err| {
        KordoraError::InvalidInput(format!("Gagal membaca unduhan CC-CEDICT: {err}"))
    })?;
    if zip_bytes.len() < MIN_CEDICT_BYTES {
        return Err(KordoraError::InvalidInput(
            "Ukuran arsip CC-CEDICT tidak valid.".to_string(),
        ));
    }

    let base_dir = rom_dir(model_cache_dir);
    std::fs::create_dir_all(&base_dir)?;
    let zip_path = base_dir.join("cedict_ts.zip");
    let extract_dir = base_dir.join(".cedict-extract");
    let _ = std::fs::remove_dir_all(&extract_dir);
    std::fs::create_dir_all(&extract_dir)?;
    std::fs::write(&zip_path, &zip_bytes)?;

    emit_pinyin_progress(app, "extract", 60, "Extracting CC-CEDICT...");
    let extract_res = extract_zip_archive(&zip_path, &extract_dir);
    let _ = std::fs::remove_file(&zip_path);
    if let Err(err) = extract_res {
        let _ = std::fs::remove_dir_all(&extract_dir);
        return Err(err);
    }

    let found = match find_cedict_file(&extract_dir) {
        Some(path) => path,
        None => {
            let _ = std::fs::remove_dir_all(&extract_dir);
            return Err(KordoraError::InvalidInput(
                "File CC-CEDICT tidak ditemukan di dalam arsip.".to_string(),
            ));
        }
    };
    emit_pinyin_progress(app, "verify", 80, "Verifying CC-CEDICT entries...");
    if let Err(err) = validate_cedict_file(&found) {
        let _ = std::fs::remove_dir_all(&extract_dir);
        return Err(err);
    }
    let target = cedict_path(model_cache_dir);
    let install_res = install_cedict_file(&found, &target);
    let _ = std::fs::remove_dir_all(&extract_dir);
    install_res?;
    clear_cedict_cache();

    emit_pinyin_progress(app, "done", 100, "Mandarin Pinyin dictionary ready.");
    Ok(pinyin_dict_status(model_cache_dir))
}

pub fn delete_pinyin_dict(model_cache_dir: &Path) -> KordoraResult<RomanizationDictStatus> {
    clear_cedict_cache();
    let path = cedict_path(model_cache_dir);
    let extras = [
        path.clone(),
        path.with_file_name(format!("{CEDICT_FILE_NAME}.part")),
        path.with_file_name(format!("{CEDICT_FILE_NAME}.bak")),
    ];
    for extra in extras {
        if extra.is_file() {
            std::fs::remove_file(extra)?;
        }
    }
    Ok(pinyin_dict_status(model_cache_dir))
}

fn with_segmenter<T>(
    model_cache_dir: &Path,
    f: impl FnOnce(&Segmenter) -> T,
) -> Option<T> {
    let dir = ipadic_dir(model_cache_dir);
    if !is_ipadic_complete(&dir) {
        return None;
    }
    let cache = SEGMENTER_CACHE.get_or_init(|| Mutex::new(None));
    let mut guard = cache.lock().ok()?;
    let needs_load = guard
        .as_ref()
        .is_none_or(|(cached_dir, _)| cached_dir != &dir);
    if needs_load {
        let dict = lindera::dictionary::load_fs_dictionary(&dir).ok()?;
        *guard = Some((dir, Segmenter::new(Mode::Normal, dict, None)));
    }
    guard.as_ref().map(|(_, seg)| f(seg))
}

pub fn romanize_lines(lines: &[String], model_cache_dir: &Path) -> Vec<String> {
    if detect_script_mode(lines) == ScriptMode::Chinese {
        return with_cedict(model_cache_dir, |cedict| {
            lines
                .iter()
                .map(|line| romanize_chinese_line(line, cedict))
                .collect()
        });
    }
    romanize_lines_with_japanese(lines, model_cache_dir)
}

fn romanize_lines_with_japanese(lines: &[String], model_cache_dir: &Path) -> Vec<String> {
    let unidic_file = unidic_path(model_cache_dir);
    let unidic = if unidic_file.is_file() {
        Some(load_dict(&unidic_file))
    } else {
        None
    };

    if let Some(results) = with_segmenter(model_cache_dir, |seg| {
        lines
            .iter()
            .map(|line| romanize_line_with_segmenter(line, seg, unidic.as_ref()))
            .collect::<Vec<_>>()
    }) {
        return results;
    }

    lines
        .iter()
        .map(|line| romanize_line_fallback(line, unidic.as_ref()))
        .collect()
}

pub fn romanize_token_lines(
    lines: &[Vec<String>],
    model_cache_dir: &Path,
) -> Vec<Vec<String>> {
    if detect_script_mode_tokens(lines) == ScriptMode::Chinese {
        return with_cedict(model_cache_dir, |cedict| {
            lines
                .iter()
                .map(|tokens| romanize_chinese_tokens(tokens, cedict))
                .collect()
        });
    }
    romanize_token_lines_with_japanese(lines, model_cache_dir)
}

fn romanize_token_lines_with_japanese(
    lines: &[Vec<String>],
    model_cache_dir: &Path,
) -> Vec<Vec<String>> {
    let unidic_file = unidic_path(model_cache_dir);
    let unidic = if unidic_file.is_file() {
        Some(load_dict(&unidic_file))
    } else {
        None
    };

    if let Some(results) = with_segmenter(model_cache_dir, |seg| {
        lines
            .iter()
            .map(|tokens| romanize_tokens_with_segmenter(tokens, seg, unidic.as_ref()))
            .collect::<Vec<_>>()
    }) {
        return results;
    }

    lines
        .iter()
        .map(|tokens| {
            tokens
                .iter()
                .map(|tok| romanize_line_fallback(tok, unidic.as_ref()))
                .collect()
        })
        .collect()
}

struct SpannedJaWord {
    byte_start: usize,
    byte_end: usize,
    word: JaWord,
}

fn segment_japanese_run_spanned(
    seg: &Segmenter,
    run: &str,
    run_offset: usize,
    unidic: Option<&DictLookup>,
) -> Vec<SpannedJaWord> {
    let mut out = Vec::new();
    let mut rest = run;
    let mut rest_offset = run_offset;
    loop {
        let Ok(mut tokens) = seg.segment(Cow::Borrowed(rest)) else {
            break;
        };
        let words: Vec<(usize, usize, JaWord)> = tokens
            .iter_mut()
            .map(|t| {
                let surface = t.surface.to_string();
                let byte_start = t.byte_start;
                let byte_end = t.byte_end;
                let details = t.details();
                (byte_start, byte_end, JaWord::new(&surface, &details))
            })
            .collect();
        let Some(i) = words.iter().position(|(_, _, w)| w.unread()) else {
            out.extend(words.into_iter().map(|(s, e, word)| SpannedJaWord {
                byte_start: rest_offset + s,
                byte_end: rest_offset + e,
                word,
            }));
            return out;
        };
        let (start, end) = (words[i].0, words[i].1);
        let replacement = unidic.and_then(|u| {
            [i.saturating_sub(1), i].into_iter().find_map(|from| {
                let at = words[from].0;
                unidic_word_match(&rest[at..], u)
                    .filter(|w| at + w.surface.len() >= end || at == start)
                    .map(|w| (from, at, w))
            })
        });
        if let Some((from, at, found)) = replacement {
            out.extend(
                words
                    .into_iter()
                    .take(from)
                    .map(|(s, e, word)| SpannedJaWord {
                        byte_start: rest_offset + s,
                        byte_end: rest_offset + e,
                        word,
                    }),
            );
            let found_len = found.surface.len();
            out.push(SpannedJaWord {
                byte_start: rest_offset + at,
                byte_end: rest_offset + at + found_len,
                word: found,
            });
            rest = &rest[at + found_len..];
            rest_offset += at + found_len;
            if rest.is_empty() {
                return out;
            }
        } else {
            out.extend(words.into_iter().map(|(s, e, word)| SpannedJaWord {
                byte_start: rest_offset + s,
                byte_end: rest_offset + e,
                word,
            }));
            return out;
        }
    }
    out
}

/// Returns character indices where a new Japanese mora/syllable begins
/// (e.g. `"iru"` -> `[0, 1]`, `"sashi"` -> `[0, 2]`, `"mabataki"` -> `[0, 2, 4, 6]`).
fn romaji_mora_starts(chars: &[char]) -> Vec<usize> {
    let is_vowel = |c: char| matches!(c.to_ascii_lowercase(), 'a' | 'e' | 'i' | 'o' | 'u');
    let mut starts = Vec::new();
    if chars.is_empty() {
        return starts;
    }
    starts.push(0);
    let mut i = 0;
    while i < chars.len() {
        if is_vowel(chars[i]) {
            if i + 1 < chars.len() {
                starts.push(i + 1);
            }
            i += 1;
            continue;
        }
        // Standalone moraic 'n' before another consonant (e.g. "shinjiteru" -> shi|n|ji|te|ru)
        if chars[i].eq_ignore_ascii_case(&'n')
            && i + 1 < chars.len()
            && !is_vowel(chars[i + 1])
            && !matches!(chars[i + 1].to_ascii_lowercase(), 'y' | '\'')
        {
            starts.push(i + 1);
        }
        i += 1;
    }
    starts
}

fn push_spanned_romaji(
    out: &mut [String],
    ranges: &[(usize, usize)],
    byte_start: usize,
    byte_end: usize,
    romaji: &str,
    add_space: bool,
) {
    let text = romaji.trim();
    if text.is_empty() || byte_end <= byte_start {
        return;
    }
    let overlapping: Vec<(usize, usize, usize)> = ranges
        .iter()
        .enumerate()
        .filter_map(|(idx, &(ts, te))| {
            let os = ts.max(byte_start);
            let oe = te.min(byte_end);
            if oe > os { Some((idx, os, oe)) } else { None }
        })
        .collect();
    if overlapping.is_empty() {
        return;
    }
    if overlapping.len() == 1 {
        let idx = overlapping[0].0;
        if add_space && !out[idx].is_empty() && !out[idx].ends_with(' ') {
            out[idx].push(' ');
        }
        out[idx].push_str(text);
        return;
    }
    // Split this single word's romaji cleanly on mora/syllable boundaries (never inside "ru" or "shi")
    let total_bytes: usize = overlapping.iter().map(|(_, s, e)| e - s).sum();
    let chars: Vec<char> = text.chars().collect();
    let total_chars = chars.len();
    let mora_starts = romaji_mora_starts(&chars);
    let mut cursor = 0usize;
    let mut acc_bytes = 0usize;
    for (pos, &(idx, os, oe)) in overlapping.iter().enumerate() {
        acc_bytes += oe - os;
        let end = if pos + 1 == overlapping.len() {
            total_chars
        } else {
            let raw = (acc_bytes * total_chars) / total_bytes;
            // Snap to nearest mora boundary strictly after cursor
            mora_starts
                .iter()
                .copied()
                .filter(|&b| b > cursor && b < total_chars)
                .min_by_key(|&b| b.abs_diff(raw))
                .unwrap_or_else(|| raw.clamp(cursor, total_chars))
        };
        let end = end.clamp(cursor, total_chars);
        let piece: String = chars[cursor..end].iter().collect();
        if !piece.is_empty() {
            if pos == 0 && add_space && !out[idx].is_empty() && !out[idx].ends_with(' ') {
                out[idx].push(' ');
            }
            out[idx].push_str(&piece);
        }
        cursor = end;
    }
}

fn romanize_tokens_with_segmenter(
    tokens: &[String],
    seg: &Segmenter,
    unidic: Option<&DictLookup>,
) -> Vec<String> {
    if tokens.is_empty() {
        return Vec::new();
    }
    let mut full = String::new();
    let mut ranges: Vec<(usize, usize)> = Vec::with_capacity(tokens.len());
    for tok in tokens {
        let start = full.len();
        full.push_str(tok);
        ranges.push((start, full.len()));
    }
    if !needs_romanization(&full) {
        return vec![String::new(); tokens.len()];
    }

    let mut out = vec![String::new(); tokens.len()];
    let chars: Vec<(usize, char)> = full.char_indices().collect();
    let mut i = 0;
    while i < chars.len() {
        let (byte_pos, ch) = chars[i];
        if is_hangul_syllable(ch) {
            let start_i = i;
            i += 1;
            while i < chars.len() && is_hangul_syllable(chars[i].1) {
                i += 1;
            }
            let end_byte = chars.get(i).map_or(full.len(), |&(b, _)| b);
            let hangul_chars: Vec<char> = chars[start_i..i].iter().map(|&(_, c)| c).collect();
            let rom = romanize_hangul(&hangul_chars);
            push_spanned_romaji(&mut out, &ranges, byte_pos, end_byte, &rom, true);
            continue;
        }
        if is_japanese_char(ch) {
            i += 1;
            while i < chars.len() && is_japanese_char(chars[i].1) {
                i += 1;
            }
            let end_byte = chars.get(i).map_or(full.len(), |&(b, _)| b);
            let run = &full[byte_pos..end_byte];
            let spanned = segment_japanese_run_spanned(seg, run, byte_pos, unidic);
            let mut prev_kana = String::new();
            let mut prev_word: Option<&JaWord> = None;
            let mut w_idx = 0;
            while w_idx < spanned.len() {
                let sw = &spanned[w_idx];
                let next_sw = spanned.get(w_idx + 1);
                let counted = match (sw.word.surface.as_str(), next_sw.map(|n| &n.word)) {
                    ("一", Some(n))
                        if sw.word.is("名詞", "数")
                            && n.surface == "人"
                            && n.is("名詞", "接尾") =>
                    {
                        Some("ヒトリ")
                    }
                    ("二", Some(n))
                        if sw.word.is("名詞", "数")
                            && n.surface == "人"
                            && n.is("名詞", "接尾") =>
                    {
                        Some("フタリ")
                    }
                    ("一", Some(n)) if sw.word.is("名詞", "数") && n.surface == "粒" => {
                        Some("ヒトツブ")
                    }
                    ("二", Some(n)) if sw.word.is("名詞", "数") && n.surface == "粒" => {
                        Some("フタツブ")
                    }
                    ("一", Some(n)) if sw.word.is("名詞", "数") && n.surface == "つ" => {
                        Some("ヒトツ")
                    }
                    ("二", Some(n)) if sw.word.is("名詞", "数") && n.surface == "つ" => {
                        Some("フタツ")
                    }
                    ("一", Some(n)) if sw.word.is("名詞", "数") && n.surface == "言" => {
                        Some("ヒトコト")
                    }
                    ("二", Some(n)) if sw.word.is("名詞", "数") && n.surface == "言" => {
                        Some("フタコト")
                    }
                    ("一", Some(n)) if sw.word.is("名詞", "数") && n.surface == "息" => {
                        Some("ヒトイキ")
                    }
                    ("一", Some(n)) if sw.word.is("名詞", "数") && n.surface == "声" => {
                        Some("ヒトコエ")
                    }
                    _ => None,
                };
                if let (Some(reading), Some(n)) = (counted, next_sw) {
                    let rom = kana_to_romaji_str(reading);
                    let add_space = prev_word.is_some()
                        && !prev_word.is_some_and(|p| joins(p, &sw.word, &prev_kana));
                    push_spanned_romaji(
                        &mut out,
                        &ranges,
                        sw.byte_start,
                        n.byte_end,
                        &rom,
                        add_space,
                    );
                    prev_kana = reading.to_string();
                    prev_word = Some(&n.word);
                    w_idx += 2;
                    continue;
                }
                let reading_opt = match &sw.word.reading {
                    Some(r)
                        if sw.word.surface == "何"
                            && r == "ナニ"
                            && next_sw
                                .and_then(|n| n.word.reading.as_deref())
                                .is_some_and(|n| {
                                    n.starts_with([
                                        'タ', 'チ', 'ツ', 'テ', 'ト', 'ダ', 'デ', 'ド', 'ナ', 'ヌ',
                                        'ネ', 'ノ',
                                    ])
                                }) =>
                    {
                        Some("ナン".to_string())
                    }
                    Some(r) => Some(r.clone()),
                    None if sw.word.surface.chars().all(is_japanese_kana) => {
                        Some(to_katakana(&sw.word.surface))
                    }
                    None => None,
                };
                let (rom, cur_kana) = match reading_opt {
                    Some(r) => (kana_to_romaji_str(&r), r),
                    None => (sw.word.surface.clone(), String::new()),
                };
                let tail = cur_kana
                    .starts_with(['ァ', 'ィ', 'ゥ', 'ェ', 'ォ', 'ャ', 'ュ', 'ョ', 'ヮ', 'ー']);
                let add_space = !tail
                    && prev_word.is_some()
                    && !prev_word.is_some_and(|p| joins(p, &sw.word, &prev_kana));
                push_spanned_romaji(
                    &mut out,
                    &ranges,
                    sw.byte_start,
                    sw.byte_end,
                    &rom,
                    add_space,
                );
                prev_kana = cur_kana;
                prev_word = Some(&sw.word);
                w_idx += 1;
            }
            continue;
        }
        i += 1;
    }

    out.into_iter().map(|s| s.trim().to_string()).collect()
}

impl JaWord {
    fn new(surface: &str, details: &[&str]) -> Self {
        let field = |i: usize| details.get(i).copied().filter(|f| !f.is_empty() && *f != "*");
        let text = |i: usize| field(i).unwrap_or_default().to_owned();
        let reading = field(7)
            .filter(|r| r.chars().all(|c| matches!(c as u32, 0x30A1..=0x30FA | 0x30FC)))
            .map(|r| said(r, field(8).unwrap_or(r)));
        Self {
            surface: surface.to_owned(),
            pos: (text(0), text(1)),
            form: text(5),
            reading,
        }
    }

    fn unread(&self) -> bool {
        self.reading.is_none() && self.surface.chars().any(is_kanji_like)
    }

    fn is(&self, pos: &str, sub: &str) -> bool {
        self.pos.0 == pos && (sub.is_empty() || self.pos.1 == sub)
    }
}

fn said(reading: &str, pron: &str) -> String {
    if reading.chars().count() != pron.chars().count() {
        return reading.to_owned();
    }
    reading
        .chars()
        .zip(pron.chars())
        .map(|(r, p)| match (r, p) {
            ('ハ', 'ワ') => 'ワ',
            ('ヘ', 'エ') => 'エ',
            _ => r,
        })
        .collect()
}

fn unidic_word_match(text: &str, unidic: &DictLookup) -> Option<JaWord> {
    if unidic.max_bytes == 0 || text.is_empty() {
        return None;
    }
    let text_hira = to_hiragana(text);
    let ends: Vec<usize> = text_hira
        .char_indices()
        .map(|(i, _)| i)
        .skip(1)
        .chain([text_hira.len()])
        .take_while(|&e| e <= unidic.max_bytes)
        .collect();
    let (len, entries) = ends
        .into_iter()
        .rev()
        .find_map(|e| unidic.map.get(&text_hira[..e]).map(|r| (e, r)))?;
    let surface = &text[..len];
    let before_word = text[len..].chars().next().is_some_and(is_japanese_char);
    let entry = entries
        .iter()
        .find(|e| e.kind.starts_with('p') == before_word)
        .or(entries.first())?;
    let mut kind = entry.kind.chars();
    let pos = match kind.next() {
        Some('v') => ("動詞", "自立"),
        Some('j') => ("形容詞", "自立"),
        Some('a') => ("名詞", "形容動詞語幹"),
        Some('d') => ("副詞", "一般"),
        Some('s') => ("名詞", "接尾"),
        Some('p') => ("接頭詞", "名詞接続"),
        Some('r') => ("名詞", "代名詞"),
        Some('i') => ("感動詞", ""),
        Some('c') => ("接続詞", ""),
        Some('t') => ("連体詞", ""),
        _ => ("名詞", "一般"),
    };
    let form = match kind.next() {
        Some('0') => "未然形",
        Some('1') => "連用形",
        Some('t') => "連用タ接続",
        Some('b') => "基本形",
        Some('k') => "仮定形",
        Some('m') => "命令ｅ",
        Some('g') => "ガル接続",
        _ => "",
    };
    Some(JaWord {
        surface: surface.to_owned(),
        pos: (pos.0.to_owned(), pos.1.to_owned()),
        form: form.to_owned(),
        reading: Some(entry.reading.clone()),
    })
}

fn segment_japanese_run(
    seg: &Segmenter,
    run: &str,
    unidic: Option<&DictLookup>,
) -> Vec<JaWord> {
    let mut out = Vec::new();
    let mut rest = run;
    loop {
        let Ok(mut tokens) = seg.segment(Cow::Borrowed(rest)) else {
            break;
        };
        let words: Vec<(usize, usize, JaWord)> = tokens
            .iter_mut()
            .map(|t| {
                let surface = t.surface.to_string();
                let byte_start = t.byte_start;
                let byte_end = t.byte_end;
                let details = t.details();
                (byte_start, byte_end, JaWord::new(&surface, &details))
            })
            .collect();
        let Some(i) = words.iter().position(|(_, _, w)| w.unread()) else {
            out.extend(words.into_iter().map(|(_, _, w)| w));
            return out;
        };
        let (start, end) = (words[i].0, words[i].1);
        let replacement = unidic.and_then(|u| {
            [i.saturating_sub(1), i].into_iter().find_map(|from| {
                let at = words[from].0;
                unidic_word_match(&rest[at..], u)
                    .filter(|w| at + w.surface.len() >= end || at == start)
                    .map(|w| (from, at, w))
            })
        });
        if let Some((from, at, found)) = replacement {
            out.extend(words.into_iter().take(from).map(|(_, _, w)| w));
            rest = &rest[at + found.surface.len()..];
            out.push(found);
            if rest.is_empty() {
                return out;
            }
        } else {
            // Keep unread word as-is instead of dropping the whole line
            out.extend(words.into_iter().map(|(_, _, w)| w));
            return out;
        }
    }
    out
}

fn joins(prev: &JaWord, w: &JaWord, kana: &str) -> bool {
    let te = |word: &JaWord| {
        word.is("助詞", "") && matches!(word.surface.as_str(), "て" | "で" | "ば" | "ちゃ" | "じゃ")
    };
    let conjugated =
        prev.is("動詞", "") || prev.is("形容詞", "") || prev.is("助動詞", "") || te(prev);
    let ending = conjugated && prev.form != "基本形";
    let explaining = |word: &JaWord| word.surface == "ん" && word.is("名詞", "非自立");
    let loanword = |word: &JaWord| {
        !word.surface.is_empty()
            && word
                .surface
                .chars()
                .all(|c| matches!(c as u32, 0x30A1..=0x30FA | 0x30FC))
    };
    kana.ends_with('ッ')
        || prev.is("接頭詞", "")
        || w.is("名詞", "接尾")
        || w.is("形容詞", "接尾")
        || w.is("動詞", "接尾")
        || (w.is("名詞", "数") && prev.is("名詞", "数"))
        || (loanword(prev)
            && loanword(w)
            && prev.surface.chars().count().min(w.surface.chars().count()) <= 2)
        || (ending && w.is("助動詞", ""))
        || (conjugated && te(w))
        || (conjugated && explaining(w))
        || (conjugated
            && w.is("助詞", "並立助詞")
            && matches!(w.surface.as_str(), "たり" | "だり"))
        || (prev.is("動詞", "")
            && (w.is("動詞", "非自立")
                || w.is("形容詞", "非自立")
                || (prev.form == "連用形" && w.is("動詞", "自立"))))
        || (prev.is("動詞", "")
            && w.is("形容詞", "自立")
            && w.surface.starts_with('な'))
        || (te(prev)
            && w.is("動詞", "非自立")
            && (matches!(w.surface.as_str(), "る" | "く") || w.surface.starts_with('て')))
        || (explaining(prev) && w.is("助動詞", ""))
}

fn words_to_romaji(words: &[JaWord]) -> String {
    let mut out: Vec<String> = Vec::new();
    let mut kana = String::new();
    let mut prev: Option<&JaWord> = None;
    let mut i = 0;
    while i < words.len() {
        let w = &words[i];
        let counted = match (w.surface.as_str(), words.get(i + 1)) {
            ("一", Some(n))
                if w.is("名詞", "数") && n.surface == "人" && n.is("名詞", "接尾") =>
            {
                Some("ヒトリ")
            }
            ("二", Some(n))
                if w.is("名詞", "数") && n.surface == "人" && n.is("名詞", "接尾") =>
            {
                Some("フタリ")
            }
            ("一", Some(n)) if w.is("名詞", "数") && n.surface == "粒" => Some("ヒトツブ"),
            ("二", Some(n)) if w.is("名詞", "数") && n.surface == "粒" => Some("フタツブ"),
            ("一", Some(n)) if w.is("名詞", "数") && n.surface == "つ" => Some("ヒトツ"),
            ("二", Some(n)) if w.is("名詞", "数") && n.surface == "つ" => Some("フタツ"),
            ("一", Some(n)) if w.is("名詞", "数") && n.surface == "言" => Some("ヒトコト"),
            ("二", Some(n)) if w.is("名詞", "数") && n.surface == "言" => Some("フタコト"),
            ("一", Some(n)) if w.is("名詞", "数") && n.surface == "息" => Some("ヒトイキ"),
            ("一", Some(n)) if w.is("名詞", "数") && n.surface == "声" => Some("ヒトコエ"),
            _ => None,
        };
        let reading = match counted {
            Some(r) => {
                i += 1;
                r.to_owned()
            }
            None => match &w.reading {
                Some(r)
                    if w.surface == "何"
                        && r == "ナニ"
                        && words
                            .get(i + 1)
                            .and_then(|n| n.reading.as_deref())
                            .is_some_and(|n| {
                                n.starts_with([
                                    'タ', 'チ', 'ツ', 'テ', 'ト', 'ダ', 'デ', 'ド', 'ナ', 'ヌ',
                                    'ネ', 'ノ',
                                ])
                            }) =>
                {
                    "ナン".to_owned()
                }
                Some(r) => r.clone(),
                None if w.surface.chars().all(is_japanese_kana) => to_katakana(&w.surface),
                None => {
                    if !kana.is_empty() {
                        out.push(kana_to_romaji_str(&kana));
                        kana.clear();
                    }
                    out.push(w.surface.clone());
                    prev = Some(w);
                    i += 1;
                    continue;
                }
            },
        };
        let tail =
            reading.starts_with(['ァ', 'ィ', 'ゥ', 'ェ', 'ォ', 'ャ', 'ュ', 'ョ', 'ヮ', 'ー']);
        if !tail && !prev.is_some_and(|p| joins(p, w, &kana)) && !kana.is_empty() {
            out.push(kana_to_romaji_str(&kana));
            kana.clear();
        }
        kana.push_str(&reading);
        prev = Some(w);
        i += 1;
    }
    if !kana.is_empty() {
        out.push(kana_to_romaji_str(&kana));
    }
    out.into_iter()
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}

fn kana_to_romaji_str(kana: &str) -> String {
    let mut out = String::new();
    let mut pending_sokuon = false;
    append_kana(&mut out, kana, &mut pending_sokuon);
    out
}

fn romanize_line_with_segmenter(
    line: &str,
    seg: &Segmenter,
    unidic: Option<&DictLookup>,
) -> String {
    if !needs_romanization(line) {
        return String::new();
    }
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::new();
    let mut i = 0;
    while i < chars.len() {
        if is_hangul_syllable(chars[i]) {
            let start = i;
            i += 1;
            while i < chars.len() && is_hangul_syllable(chars[i]) {
                i += 1;
            }
            if !out.is_empty() && !out.ends_with(' ') {
                out.push(' ');
            }
            out.push_str(&romanize_hangul(&chars[start..i]));
            continue;
        }
        if is_japanese_char(chars[i]) {
            let start = i;
            i += 1;
            while i < chars.len() && is_japanese_char(chars[i]) {
                i += 1;
            }
            let run: String = chars[start..i].iter().collect();
            let words = segment_japanese_run(seg, &run, unidic);
            let romaji = words_to_romaji(&words);
            if !romaji.is_empty() {
                if !out.is_empty() && !out.ends_with([' ', '(', '[', '"']) {
                    out.push(' ');
                }
                out.push_str(&romaji);
            }
            continue;
        }
        let ch = chars[i];
        match ch {
            '、' => out.push_str(", "),
            '。' => out.push_str(". "),
            '「' | '」' | '『' | '』' => out.push('"'),
            '【' => out.push('['),
            '】' => out.push(']'),
            '・' => out.push(' '),
            '〜' => out.push('~'),
            '　' => out.push(' '),
            c => out.push(c),
        }
        i += 1;
    }
    let normalized = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if normalized.chars().any(|ch| ch.is_ascii_alphabetic()) {
        normalized
    } else {
        String::new()
    }
}

fn romanize_line_fallback(line: &str, dict: Option<&DictLookup>) -> String {
    if !needs_romanization(line) {
        return String::new();
    }
    let chars: Vec<char> = line.chars().collect();
    let mut out = String::new();
    let mut pending_sokuon = false;
    let mut index = 0;
    while index < chars.len() {
        if is_hangul_syllable(chars[index]) {
            let start = index;
            index += 1;
            while index < chars.len() && is_hangul_syllable(chars[index]) {
                index += 1;
            }
            let romaji = romanize_hangul(&chars[start..index]);
            push_romaji(&mut out, &mut pending_sokuon, &romaji);
            continue;
        }
        if let Some(lookup) = dict
            && let Some((len, reading)) = lookup.longest_match(&chars, index)
        {
            let reading = reading.to_string();
            append_kana(&mut out, &reading, &mut pending_sokuon);
            index += len;
            continue;
        }
        if is_kana_letter(chars[index]) {
            let start = index;
            index += 1;
            while index < chars.len() && is_kana_chunk(chars[index]) {
                index += 1;
            }
            let chunk: String = chars[start..index].iter().collect();
            append_kana(&mut out, &chunk, &mut pending_sokuon);
            continue;
        }
        if is_prolonged(chars[index]) {
            if let Some(vowel) = last_vowel(&out) {
                out.push(vowel);
            }
            index += 1;
            continue;
        }
        pending_sokuon = false;
        out.push(chars[index]);
        index += 1;
    }
    let trimmed = out.trim();
    if trimmed.chars().any(|ch| ch.is_ascii_alphabetic()) {
        trimmed.to_string()
    } else {
        String::new()
    }
}

fn needs_romanization(line: &str) -> bool {
    line.chars()
        .any(|ch| is_hangul_syllable(ch) || is_kanji_like(ch) || is_kana_letter(ch))
}

fn is_hangul_syllable(ch: char) -> bool {
    matches!(ch, '\u{AC00}'..='\u{D7A3}')
}

fn is_kanji_like(ch: char) -> bool {
    matches!(
        ch,
        '\u{3400}'..='\u{4DBF}'
            | '\u{4E00}'..='\u{9FFF}'
            | '\u{F900}'..='\u{FAFF}'
            | '\u{3005}'..='\u{3007}'
    )
}

fn is_japanese_kana(ch: char) -> bool {
    matches!(
        ch as u32,
        0x3041..=0x3096
            | 0x309D..=0x309F
            | 0x30A1..=0x30FA
            | 0x30FC..=0x30FF
            | 0x31F0..=0x31FF
    )
}

fn is_japanese_char(ch: char) -> bool {
    is_japanese_kana(ch) || is_kanji_like(ch)
}

fn is_kana_letter(ch: char) -> bool {
    matches!(ch, '\u{3041}'..='\u{3096}' | '\u{30A1}'..='\u{30FA}')
}

fn is_prolonged(ch: char) -> bool {
    matches!(ch, 'ー' | 'ｰ')
}

fn is_kana_chunk(ch: char) -> bool {
    is_kana_letter(ch) || is_prolonged(ch)
}

impl DictLookup {
    fn longest_match<'a>(&'a self, chars: &[char], start: usize) -> Option<(usize, &'a str)> {
        if self.max_chars == 0 || start >= chars.len() || !self.first_chars.contains(&chars[start])
        {
            return None;
        }
        let limit = self.max_chars.min(chars.len() - start);
        let mut buffer = String::new();
        let mut best: Option<(usize, &'a str)> = None;
        for len in 1..=limit {
            buffer.push(chars[start + len - 1]);
            let key = to_hiragana(&buffer);
            if let Some(entries) = self.map.get(key.as_str())
                && span_has_kanji_like(&chars[start..start + len])
                && let Some(first) = entries.first()
            {
                best = Some((len, first.reading.as_str()));
            }
        }
        best
    }
}

fn span_has_kanji_like(chars: &[char]) -> bool {
    chars.iter().any(|ch| is_kanji_like(*ch))
}

fn romanize_hangul(chars: &[char]) -> String {
    let syllables: Vec<HangulSyllable> = chars
        .iter()
        .copied()
        .map(HangulSyllable::decompose)
        .collect();
    let mut out = String::new();
    let mut forced_initial: Option<&str> = None;
    for (index, syllable) in syllables.iter().enumerate() {
        let initial = forced_initial.take().unwrap_or(HANGUL_CHO[syllable.cho]);
        let (final_rom, next_force) = hangul_coda(syllable, syllables.get(index + 1));
        forced_initial = next_force;
        out.push_str(initial);
        out.push_str(HANGUL_JUNG[syllable.jung]);
        out.push_str(final_rom);
    }
    out
}

impl HangulSyllable {
    fn decompose(ch: char) -> Self {
        let code = ch as u32 - 0xAC00;
        Self {
            cho: (code / (21 * 28)) as usize,
            jung: ((code % (21 * 28)) / 28) as usize,
            jong: (code % 28) as usize,
        }
    }
}

fn hangul_coda(
    syllable: &HangulSyllable,
    next: Option<&HangulSyllable>,
) -> (&'static str, Option<&'static str>) {
    let jong = syllable.jong;
    if jong == 0 {
        return ("", None);
    }
    let Some(next) = next else {
        return (HANGUL_JONG[jong], None);
    };
    if next.cho == 11 {
        let carry = HANGUL_LINK_CARRY[jong];
        if !carry.is_empty() {
            return (HANGUL_LINK_STAY[jong], Some(carry));
        }
    }
    if jong == 8 && next.cho == 5 {
        return ("l", Some("l"));
    }
    let this_n = matches!(jong, 4..=6);
    let next_r = next.cho == 5;
    if this_n && next_r {
        return ("l", Some("l"));
    }
    let this_l = jong == 8;
    let next_n = next.cho == 2;
    if this_l && next_n {
        return ("l", Some("l"));
    }
    (HANGUL_JONG[jong], None)
}

fn append_kana(out: &mut String, chunk: &str, pending_sokuon: &mut bool) {
    let chars: Vec<char> = chunk.chars().map(katakana_to_hiragana).collect();
    let mut index = 0;
    while index < chars.len() {
        let ch = chars[index];
        if ch == 'っ' {
            *pending_sokuon = true;
            index += 1;
            continue;
        }
        if is_prolonged(ch) {
            if let Some(vowel) = last_vowel(out) {
                out.push(vowel);
            }
            index += 1;
            continue;
        }
        if ch == 'ん' {
            let next = chars.get(index + 1).copied();
            push_romaji(out, pending_sokuon, "n");
            if let Some(next_ch) = next
                && let Some(mora) = lookup_mora(&chars, index + 1)
                && matches!(mora.romaji.as_bytes().first(), Some(b'a' | b'e' | b'i' | b'o' | b'u' | b'y'))
                && next_ch != 'ん'
            {
                out.push('\'');
            }
            index += 1;
            continue;
        }
        if let Some(mora) = lookup_mora(&chars, index) {
            push_romaji(out, pending_sokuon, mora.romaji);
            index += mora.consumed;
            continue;
        }
        *pending_sokuon = false;
        out.push(ch);
        index += 1;
    }
}

fn push_romaji(out: &mut String, pending_sokuon: &mut bool, romaji: &str) {
    if *pending_sokuon {
        if romaji.starts_with("ch") {
            out.push('t');
        } else if let Some(first) = romaji.chars().next()
            && first.is_ascii_alphabetic()
            && !matches!(first, 'a' | 'e' | 'i' | 'o' | 'u')
        {
            out.push(first);
        }
        *pending_sokuon = false;
    }
    out.push_str(romaji);
}

fn last_vowel(text: &str) -> Option<char> {
    text.chars()
        .rev()
        .find(|ch| matches!(ch, 'a' | 'e' | 'i' | 'o' | 'u'))
}

fn katakana_to_hiragana(ch: char) -> char {
    if matches!(ch as u32, 0x30A1..=0x30F6) {
        char::from_u32(ch as u32 - 0x60).unwrap_or(ch)
    } else {
        ch
    }
}

fn lookup_mora(chars: &[char], index: usize) -> Option<Mora> {
    let ch = chars[index];
    if let Some(&small) = chars.get(index + 1)
        && let Some(romaji) = lookup_digraph(ch, small)
    {
        return Some(Mora {
            romaji,
            consumed: 2,
        });
    }
    lookup_single(ch).map(|romaji| Mora {
        romaji,
        consumed: 1,
    })
}

fn lookup_single(ch: char) -> Option<&'static str> {
    let romaji = match ch {
        'あ' => "a",
        'い' => "i",
        'う' => "u",
        'え' => "e",
        'お' => "o",
        'か' => "ka",
        'き' => "ki",
        'く' => "ku",
        'け' => "ke",
        'こ' => "ko",
        'さ' => "sa",
        'し' => "shi",
        'す' => "su",
        'せ' => "se",
        'そ' => "so",
        'た' => "ta",
        'ち' => "chi",
        'つ' => "tsu",
        'て' => "te",
        'と' => "to",
        'な' => "na",
        'に' => "ni",
        'ぬ' => "nu",
        'ね' => "ne",
        'の' => "no",
        'は' => "ha",
        'ひ' => "hi",
        'ふ' => "fu",
        'へ' => "he",
        'ほ' => "ho",
        'ま' => "ma",
        'み' => "mi",
        'む' => "mu",
        'め' => "me",
        'も' => "mo",
        'や' => "ya",
        'ゆ' => "yu",
        'よ' => "yo",
        'ら' => "ra",
        'り' => "ri",
        'る' => "ru",
        'れ' => "re",
        'ろ' => "ro",
        'わ' => "wa",
        'ゐ' => "i",
        'ゑ' => "e",
        'を' => "o",
        'が' => "ga",
        'ぎ' => "gi",
        'ぐ' => "gu",
        'げ' => "ge",
        'ご' => "go",
        'ざ' => "za",
        'じ' => "ji",
        'ず' => "zu",
        'ぜ' => "ze",
        'ぞ' => "zo",
        'だ' => "da",
        'ぢ' => "ji",
        'づ' => "zu",
        'で' => "de",
        'ど' => "do",
        'ば' => "ba",
        'び' => "bi",
        'ぶ' => "bu",
        'べ' => "be",
        'ぼ' => "bo",
        'ぱ' => "pa",
        'ぴ' => "pi",
        'ぷ' => "pu",
        'ぺ' => "pe",
        'ぽ' => "po",
        'ぁ' => "a",
        'ぃ' => "i",
        'ぅ' => "u",
        'ぇ' => "e",
        'ぉ' => "o",
        'ゃ' => "ya",
        'ゅ' => "yu",
        'ょ' => "yo",
        'ゎ' => "wa",
        'ゔ' => "vu",
        _ => return None,
    };
    Some(romaji)
}

fn lookup_digraph(base: char, small: char) -> Option<&'static str> {
    const TABLE: &[(char, char, &str)] = &[
        ('き', 'ゃ', "kya"),
        ('き', 'ゅ', "kyu"),
        ('き', 'ょ', "kyo"),
        ('し', 'ゃ', "sha"),
        ('し', 'ゅ', "shu"),
        ('し', 'ょ', "sho"),
        ('ち', 'ゃ', "cha"),
        ('ち', 'ゅ', "chu"),
        ('ち', 'ょ', "cho"),
        ('に', 'ゃ', "nya"),
        ('に', 'ゅ', "nyu"),
        ('に', 'ょ', "nyo"),
        ('ひ', 'ゃ', "hya"),
        ('ひ', 'ゅ', "hyu"),
        ('ひ', 'ょ', "hyo"),
        ('み', 'ゃ', "mya"),
        ('み', 'ゅ', "myu"),
        ('み', 'ょ', "myo"),
        ('り', 'ゃ', "rya"),
        ('り', 'ゅ', "ryu"),
        ('り', 'ょ', "ryo"),
        ('ぎ', 'ゃ', "gya"),
        ('ぎ', 'ゅ', "gyu"),
        ('ぎ', 'ょ', "gyo"),
        ('じ', 'ゃ', "ja"),
        ('じ', 'ゅ', "ju"),
        ('じ', 'ょ', "jo"),
        ('ぢ', 'ゃ', "ja"),
        ('ぢ', 'ゅ', "ju"),
        ('ぢ', 'ょ', "jo"),
        ('び', 'ゃ', "bya"),
        ('び', 'ゅ', "byu"),
        ('び', 'ょ', "byo"),
        ('ぴ', 'ゃ', "pya"),
        ('ぴ', 'ゅ', "pyu"),
        ('ぴ', 'ょ', "pyo"),
        ('ふ', 'ぁ', "fa"),
        ('ふ', 'ぃ', "fi"),
        ('ふ', 'ぇ', "fe"),
        ('ふ', 'ぉ', "fo"),
        ('ゔ', 'ぁ', "va"),
        ('ゔ', 'ぃ', "vi"),
        ('ゔ', 'ぇ', "ve"),
        ('ゔ', 'ぉ', "vo"),
        ('て', 'ぃ', "ti"),
        ('で', 'ぃ', "di"),
        ('と', 'ぅ', "tu"),
        ('ど', 'ぅ', "du"),
        ('う', 'ぃ', "wi"),
        ('う', 'ぇ', "we"),
        ('う', 'ぉ', "wo"),
    ];
    TABLE
        .iter()
        .find(|(row_base, row_small, _)| *row_base == base && *row_small == small)
        .map(|(_, _, romaji)| *romaji)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rom(line: &str) -> String {
        romanize_lines(&[line.to_string()], Path::new("missing-romanization-cache"))
            .into_iter()
            .next()
            .unwrap_or_default()
    }

    #[test]
    fn hangul_revised_romanization_contains_sarang() {
        let out = rom("사랑");
        assert!(out.contains("sarang"), "got {out}");
        assert_eq!(rom("안녕하세요"), "annyeonghaseyo");
    }

    #[test]
    fn kana_to_hepburn_romaji() {
        assert_eq!(rom("ありがとう"), "arigatou");
        assert_eq!(rom("さようなら"), "sayounara");
        assert_eq!(rom("ちょっと"), "chotto");
        assert_eq!(rom("きゃ"), "kya");
        assert_eq!(rom("しょ"), "sho");
        assert_eq!(rom("スーパー"), "suupaa");
        assert_eq!(rom("アリガトウ"), "arigatou");
    }

    #[test]
    fn plain_lines_return_empty() {
        let out = romanize_lines(
            &[
                "Hello world".to_string(),
                "Selamat pagi".to_string(),
                "   ".to_string(),
            ],
            Path::new("missing-romanization-cache"),
        );
        assert_eq!(out, vec!["", "", ""]);
    }

    #[test]
    fn fallback_does_not_drop_unknown_kanji() {
        let out = rom("あと一粒の涙で");
        assert!(out.contains("一粒"), "should keep unknown kanji instead of dropping it: {out}");
        assert!(out.contains("涙"), "should keep unknown kanji instead of dropping it: {out}");
    }

    #[test]
    fn native_japanese_counters_override_ipadic_split() {
        let mk = |surface: &str, pos0: &str, pos1: &str, reading: &str| JaWord {
            surface: surface.to_string(),
            pos: (pos0.to_string(), pos1.to_string()),
            form: String::new(),
            reading: Some(reading.to_string()),
        };
        let hitotsubu = words_to_romaji(&[
            mk("一", "名詞", "数", "イチ"),
            mk("粒", "名詞", "接尾", "ツブ"),
        ]);
        assert_eq!(hitotsubu, "hitotsubu");

        let hitokoto = words_to_romaji(&[
            mk("一", "名詞", "数", "イチ"),
            mk("言", "名詞", "一般", "ゲン"),
        ]);
        assert_eq!(hitokoto, "hitokoto");

        let hitori = words_to_romaji(&[
            mk("一", "名詞", "数", "イチ"),
            mk("人", "名詞", "接尾", "ニン"),
        ]);
        assert_eq!(hitori, "hitori");
    }

    #[test]
    fn spanned_romaji_splits_on_mora_boundaries() {
        let split_two = |tok1: &str, tok2: &str, rom: &str| -> (String, String) {
            let mut out = vec![String::new(), String::new()];
            let ranges = [(0, tok1.len()), (tok1.len(), tok1.len() + tok2.len())];
            push_spanned_romaji(&mut out, &ranges, 0, tok1.len() + tok2.len(), rom, false);
            (out[0].clone(), out[1].clone())
        };
        assert_eq!(split_two("い", "る", "iru"), ("i".to_string(), "ru".to_string()));
        assert_eq!(split_two("差", "し", "sashi"), ("sa".to_string(), "shi".to_string()));
        assert_eq!(
            split_two("瞬", "き", "mabataki"),
            ("maba".to_string(), "taki".to_string())
        );
    }

    #[test]
    fn delete_missing_dict_is_ok() {
        let status = delete_dict(Path::new("missing-romanization-cache-delete")).unwrap();
        assert!(!status.installed);
        assert_eq!(status.entry_count, 0);
        assert_eq!(status.size_bytes, 0);
    }

    fn test_cedict(pairs: &[(&str, &str)]) -> CedictDict {
        let mut dict = CedictDict::default();
        for (surface, numbered) in pairs {
            insert_cedict_surface(
                &mut dict,
                surface,
                &super::numbered_pinyin_to_tone_marks(numbered),
                false,
            );
        }
        dict
    }

    #[test]
    fn numbered_pinyin_to_tone_marks() {
        assert_eq!(super::numbered_pinyin_to_tone_marks("pin1 yin1"), "pīn yīn");
        assert_eq!(super::numbered_pinyin_to_tone_marks("ping2 guo3"), "píng guǒ");
        assert_eq!(super::numbered_pinyin_to_tone_marks("nu:3"), "nǚ");
        assert_eq!(super::numbered_pinyin_to_tone_marks("lv3"), "lǚ");
        assert_eq!(super::numbered_pinyin_to_tone_marks("ma5"), "ma");
    }

    #[test]
    fn cedict_prefers_common_lowercase_over_surname_and_skips_bopomofo() {
        let mut dict = super::CedictDict::default();
        super::ingest_cedict_line(&mut dict, "花 花 [Hua1] /surname Hua/");
        super::ingest_cedict_line(&mut dict, "花 花 [hua1] /flower/");
        super::ingest_cedict_line(&mut dict, "從 从 [Cong2] /surname Cong/");
        super::ingest_cedict_line(&mut dict, "從 从 [cong2] /from/");
        super::ingest_cedict_line(&mut dict, "年 年 [Nian2] /surname Nian/");
        super::ingest_cedict_line(&mut dict, "ㄧ ㄧ [yi1] /bopomofo/");

        assert_eq!(dict.map.get("花").map(String::as_str), Some("huā"));
        assert_eq!(dict.map.get("从").map(String::as_str), Some("cóng"));
        assert_eq!(dict.map.get("年").map(String::as_str), Some("nián"));
        assert!(!dict.map.contains_key("ㄧ"));
    }

    #[test]
    fn cedict_line_indexes_traditional_and_simplified() {
        assert!(!is_cedict_entry_line("# CC-CEDICT"));
        assert!(!is_cedict_entry_line(""));
        assert!(is_cedict_entry_line("蘋果 苹果 [ping2 guo3] /apple/"));
        let mut dict = CedictDict::default();
        ingest_cedict_line(&mut dict, "# comment [nope1]");
        ingest_cedict_line(&mut dict, "蘋果 苹果 [ping2 guo3] /apple/");
        assert_eq!(
            dict.longest_match(&['苹', '果'], 0).map(|(_, py)| py),
            Some("píng guǒ")
        );
        assert_eq!(
            dict.longest_match(&['蘋', '果'], 0).map(|(_, py)| py),
            Some("píng guǒ")
        );
    }

    #[test]
    fn mandarin_line_uses_pinyin_not_japanese_kanji() {
        let dict = test_cedict(&[
            ("有点甜", "you3 dian3 tian2"),
            ("颗", "ke1"),
            ("苹果", "ping2 guo3"),
            ("等你", "deng3 ni3"),
            ("门前", "men2 qian2"),
            ("经过", "jing1 guo4"),
            ("你的", "ni3 de5"),
            ("手中", "shou3 zhong1"),
        ]);
        let line = "有点甜 一颗苹果在你的手中 等你门前经过";
        let out = romanize_chinese_line(line, Some(&dict));
        assert!(out.contains("yǒu diǎn tián"), "{out}");
        assert!(out.contains("kē"), "{out}");
        assert!(out.contains("píng guǒ"), "{out}");
        assert!(out.contains("nǐ de"), "{out}");
        assert!(out.contains("shǒu zhōng"), "{out}");
        assert!(out.contains("děng nǐ"), "{out}");
        assert!(out.contains("mén qián"), "{out}");
        assert!(out.contains("jīng guò"), "{out}");
        let lower = out.to_lowercase();
        assert!(!lower.contains("ringo"), "{out}");
        assert!(!lower.contains("shuchuu"), "{out}");
        assert!(!lower.contains("kai"), "{out}");

        let tokens = romanize_chinese_tokens(
            &["有点".to_string(), "甜的".to_string(), "苹果".to_string()],
            Some(&dict),
        );
        assert_eq!(tokens[0], "yǒu diǎn");
        assert_eq!(tokens[1], "tián 的");
        assert_eq!(tokens[2], "píng guǒ");
    }

    #[test]
    fn mandarin_without_cedict_does_not_use_japanese_ipadic() {
        let lines = vec![
            "苹果".to_string(),
            "你的手中有一颗苹果".to_string(),
        ];
        assert_eq!(detect_script_mode(&lines), ScriptMode::Chinese);
        let out = romanize_lines(&lines, Path::new("missing-romanization-cache"));
        assert_eq!(out[0], "苹果");
        assert_eq!(out[1], "你的手中有一颗苹果");
        for line in &out {
            let lower = line.to_lowercase();
            assert!(!lower.contains("ringo"), "{line}");
            assert!(!lower.contains("shuchuu"), "{line}");
            assert!(!lower.contains("kai"), "{line}");
        }
        let tokens = romanize_token_lines(
            &[vec!["苹果".to_string(), "手中".to_string()]],
            Path::new("missing-romanization-cache"),
        );
        assert_eq!(tokens, vec![vec!["苹果".to_string(), "手中".to_string()]]);
    }

    #[test]
    fn japanese_song_with_kanji_only_line_stays_japanese() {
        assert_eq!(
            detect_script_mode(&["愛".to_string()]),
            ScriptMode::Chinese
        );
        let song = vec!["ありがとう".to_string(), "愛".to_string()];
        assert_eq!(detect_script_mode(&song), ScriptMode::Japanese);
        let out = romanize_lines(&song, Path::new("missing-romanization-cache"));
        assert_eq!(out[0], "arigatou");
        assert_eq!(out[1], "");
        assert_ne!(out[1], "愛");
    }
}
