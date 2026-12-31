use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use crate::error::{KordoraError, KordoraResult};

/// BSD-licensed UniDic subset (unidic-mecab 2.1.2) used for kanji readings.
const UNIDIC_URL: &str =
    "https://raw.githubusercontent.com/grapedjuice/aeri/main/assets/japanese/unidic.tsv";
const MIN_DICT_BYTES: usize = 100 * 1024;
const PROGRESS_EVENT: &str = "romanization-download-progress";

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
/// Final consonant kept when a batchim links into a following vowel.
const HANGUL_LINK_STAY: [&str; 28] = [
    "", "", "", "k", "", "n", "n", "", "", "l", "l", "l", "l", "l", "l", "l", "", "", "p", "", "",
    "", "", "", "", "", "", "",
];
/// Consonant carried onto the next syllable when the following initial is silent ㅇ.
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

struct DictLookup {
    map: HashMap<String, String>,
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

fn dict_path(model_cache_dir: &Path) -> PathBuf {
    model_cache_dir.join("romanization").join("unidic.tsv")
}

pub fn dict_status(model_cache_dir: &Path) -> RomanizationDictStatus {
    let path = dict_path(model_cache_dir);
    let installed = path.is_file();
    let size_bytes = if installed {
        std::fs::metadata(&path).map(|meta| meta.len()).unwrap_or(0)
    } else {
        0
    };
    let entry_count = if installed {
        count_dict_entries(&path)
    } else {
        0
    };
    RomanizationDictStatus {
        installed,
        path: path.to_string_lossy().to_string(),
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

fn load_dict(path: &Path) -> DictLookup {
    let mut map = HashMap::new();
    let mut max_chars = 0usize;
    let mut first_chars = HashSet::new();
    let Ok(file) = std::fs::File::open(path) else {
        return DictLookup {
            map,
            max_chars,
            first_chars,
        };
    };
    for line in BufReader::new(file).lines() {
        let Ok(line) = line else {
            continue;
        };
        let Some((surface, reading)) = parse_dict_row(&line) else {
            continue;
        };
        if map.contains_key(surface) {
            continue;
        }
        if let Some(first) = surface.chars().next() {
            first_chars.insert(first);
        }
        max_chars = max_chars.max(surface.chars().count());
        map.insert(surface.to_string(), reading.to_string());
    }
    DictLookup {
        map,
        max_chars,
        first_chars,
    }
}

fn parse_dict_row(line: &str) -> Option<(&str, &str)> {
    let trimmed = line.trim().trim_start_matches('\u{feff}').trim();
    if trimmed.is_empty() || trimmed.starts_with('#') {
        return None;
    }
    let mut parts = trimmed.split('\t');
    let surface = parts.next()?.trim();
    let reading = parts.next()?.trim();
    if surface.is_empty() || reading.is_empty() {
        None
    } else {
        Some((surface, reading))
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

pub async fn download_dict(
    app: &AppHandle,
    model_cache_dir: &Path,
) -> KordoraResult<RomanizationDictStatus> {
    emit_progress(
        app,
        "start",
        5,
        "Preparing romanization dictionary download...",
    );
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(300))
        .user_agent("Kordora/0.2 (https://github.com/SayMaven/kordora)")
        .build()
        .map_err(|err| KordoraError::InvalidInput(format!("HTTP client error: {err}")))?;

    emit_progress(app, "download", 15, "Downloading UniDic dictionary...");
    let response = client
        .get(UNIDIC_URL)
        .header("Accept-Encoding", "identity")
        .send()
        .await
        .map_err(|err| {
            KordoraError::InvalidInput(format!("Gagal mengunduh kamus romanisasi: {err}"))
        })?;
    if !response.status().is_success() {
        return Err(KordoraError::InvalidInput(format!(
            "Gagal mengunduh kamus romanisasi (HTTP {})",
            response.status()
        )));
    }

    emit_progress(app, "download", 45, "Receiving dictionary...");
    let bytes = response.bytes().await.map_err(|err| {
        KordoraError::InvalidInput(format!("Gagal membaca unduhan kamus romanisasi: {err}"))
    })?;
    emit_progress(app, "validate", 75, "Validating dictionary...");
    validate_dict_bytes(&bytes)?;

    emit_progress(app, "write", 90, "Saving dictionary...");
    let path = dict_path(model_cache_dir);
    write_dict_atomic(&path, &bytes)?;
    emit_progress(app, "done", 100, "Romanization dictionary ready.");
    Ok(dict_status(model_cache_dir))
}

fn validate_dict_bytes(bytes: &[u8]) -> KordoraResult<()> {
    if bytes.len() <= MIN_DICT_BYTES {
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
    let path = dict_path(model_cache_dir);
    if path.is_file() {
        std::fs::remove_file(&path)?;
    }
    Ok(dict_status(model_cache_dir))
}

pub fn romanize_lines(lines: &[String], model_cache_dir: &Path) -> Vec<String> {
    let path = dict_path(model_cache_dir);
    let dict = if path.is_file() {
        Some(load_dict(&path))
    } else {
        None
    };
    lines
        .iter()
        .map(|line| romanize_line(line, dict.as_ref()))
        .collect()
}

fn romanize_line(line: &str, dict: Option<&DictLookup>) -> String {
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
        if is_kanji_like(chars[index]) {
            pending_sokuon = false;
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
            if let Some(reading) = self.map.get(buffer.as_str())
                && span_has_kanji_like(&chars[start..start + len])
            {
                best = Some((len, reading.as_str()));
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
            cho: (code / 588) as usize,
            jung: ((code % 588) / 28) as usize,
            jong: (code % 28) as usize,
        }
    }
}

fn hangul_coda<'a>(
    syllable: &'a HangulSyllable,
    next: Option<&'a HangulSyllable>,
) -> (&'a str, Option<&'a str>) {
    let Some(next) = next else {
        return (HANGUL_JONG[syllable.jong], None);
    };
    if next.cho == 11 && syllable.jong != 0 && syllable.jong != 21 {
        return (
            HANGUL_LINK_STAY[syllable.jong],
            Some(HANGUL_LINK_CARRY[syllable.jong]),
        );
    }
    if let Some((final_rom, next_initial)) = liquid_assimilation(syllable.jong, next.cho) {
        return (final_rom, Some(next_initial));
    }
    (HANGUL_JONG[syllable.jong], None)
}

fn liquid_assimilation(jong: usize, next_cho: usize) -> Option<(&'static str, &'static str)> {
    let this_n = matches!(jong, 4..=6);
    let this_l = jong == 8;
    let next_n = next_cho == 2;
    let next_l = next_cho == 5;
    if (this_n && next_l) || (this_l && (next_n || next_l)) {
        Some(("l", "l"))
    } else {
        None
    }
}

fn append_kana(out: &mut String, text: &str, pending_sokuon: &mut bool) {
    let chars: Vec<char> = text.chars().map(to_hiragana).collect();
    let mut index = 0;
    while index < chars.len() {
        let ch = chars[index];
        if ch == 'っ' {
            if let Some(mora) = mora_at(&chars, index + 1) {
                let mut romaji = String::new();
                if let Some(geminate) = geminate_char(mora.romaji) {
                    romaji.push(geminate);
                }
                romaji.push_str(mora.romaji);
                push_romaji(out, pending_sokuon, &romaji);
                index += 1 + mora.consumed;
            } else {
                *pending_sokuon = true;
                index += 1;
            }
            continue;
        }
        if ch == 'ー' {
            if let Some(vowel) = last_vowel(out) {
                out.push(vowel);
            }
            index += 1;
            continue;
        }
        if ch == 'ん' {
            let next = chars.get(index + 1).copied();
            push_romaji(out, pending_sokuon, n_romaji(next));
            index += 1;
            continue;
        }
        if let Some(mora) = mora_at(&chars, index) {
            push_romaji(out, pending_sokuon, mora.romaji);
            index += mora.consumed;
            continue;
        }
        let other = ch.to_string();
        if geminate_char(&other).is_none() {
            *pending_sokuon = false;
        }
        push_romaji(out, pending_sokuon, &other);
        index += 1;
    }
}

fn push_romaji(out: &mut String, pending_sokuon: &mut bool, romaji: &str) {
    if *pending_sokuon {
        if let Some(geminate) = geminate_char(romaji) {
            out.push(geminate);
        }
        *pending_sokuon = false;
    }
    out.push_str(romaji);
}

fn geminate_char(romaji: &str) -> Option<char> {
    if romaji.starts_with("ch") {
        return Some('t');
    }
    let ch = romaji.chars().next()?;
    if ch.is_ascii_lowercase() && !matches!(ch, 'a' | 'e' | 'i' | 'o' | 'u') {
        Some(ch)
    } else {
        None
    }
}

fn last_vowel(text: &str) -> Option<char> {
    text.chars()
        .rev()
        .find(|ch| matches!(ch, 'a' | 'i' | 'u' | 'e' | 'o'))
}

fn n_romaji(next: Option<char>) -> &'static str {
    match next {
        Some(ch) if is_vowel_kana(ch) || is_y_row(ch) => "n'",
        Some(ch) if is_bmp_kana(ch) => "m",
        _ => "n",
    }
}

fn is_vowel_kana(ch: char) -> bool {
    matches!(
        ch,
        'あ' | 'い' | 'う' | 'え' | 'お' | 'ぁ' | 'ぃ' | 'ぅ' | 'ぇ' | 'ぉ'
    )
}

fn is_y_row(ch: char) -> bool {
    matches!(ch, 'や' | 'ゆ' | 'よ' | 'ゃ' | 'ゅ' | 'ょ')
}

fn is_bmp_kana(ch: char) -> bool {
    matches!(
        ch,
        'ば' | 'び'
            | 'ぶ'
            | 'べ'
            | 'ぼ'
            | 'ぱ'
            | 'ぴ'
            | 'ぷ'
            | 'ぺ'
            | 'ぽ'
            | 'ま'
            | 'み'
            | 'む'
            | 'め'
            | 'も'
    )
}

fn to_hiragana(ch: char) -> char {
    match ch {
        '\u{30A1}'..='\u{30F6}' => char::from_u32(ch as u32 - 0x60).unwrap_or(ch),
        'ｰ' => 'ー',
        _ => ch,
    }
}

fn mora_at(chars: &[char], index: usize) -> Option<Mora> {
    let ch = *chars.get(index)?;
    if let Some(&next) = chars.get(index + 1)
        && let Some(romaji) = digraph(ch, next)
    {
        return Some(Mora {
            romaji,
            consumed: 2,
        });
    }
    hiragana_romaji(ch).map(|romaji| Mora {
        romaji,
        consumed: 1,
    })
}

fn hiragana_romaji(ch: char) -> Option<&'static str> {
    const TABLE: [&str; 84] = [
        "a", "a", "i", "i", "u", "u", "e", "e", "o", "o", "ka", "ga", "ki", "gi", "ku", "gu", "ke",
        "ge", "ko", "go", "sa", "za", "shi", "ji", "su", "zu", "se", "ze", "so", "zo", "ta", "da",
        "chi", "ji", "", "tsu", "zu", "te", "de", "to", "do", "na", "ni", "nu", "ne", "no", "ha",
        "ba", "pa", "hi", "bi", "pi", "fu", "bu", "pu", "he", "be", "pe", "ho", "bo", "po", "ma",
        "mi", "mu", "me", "mo", "ya", "ya", "yu", "yu", "yo", "yo", "ra", "ri", "ru", "re", "ro",
        "wa", "wa", "wi", "we", "wo", "", "vu",
    ];
    let index = (ch as u32).wrapping_sub(0x3041) as usize;
    let value = TABLE.get(index).copied()?;
    if value.is_empty() { None } else { Some(value) }
}

fn digraph(base: char, small: char) -> Option<&'static str> {
    const TABLE: &[(char, char, &str)] = &[
        ('き', 'ゃ', "kya"),
        ('き', 'ゅ', "kyu"),
        ('き', 'ょ', "kyo"),
        ('ぎ', 'ゃ', "gya"),
        ('ぎ', 'ゅ', "gyu"),
        ('ぎ', 'ょ', "gyo"),
        ('し', 'ゃ', "sha"),
        ('し', 'ゅ', "shu"),
        ('し', 'ょ', "sho"),
        ('し', 'ぇ', "she"),
        ('じ', 'ゃ', "ja"),
        ('じ', 'ゅ', "ju"),
        ('じ', 'ょ', "jo"),
        ('じ', 'ぇ', "je"),
        ('ち', 'ゃ', "cha"),
        ('ち', 'ゅ', "chu"),
        ('ち', 'ょ', "cho"),
        ('ち', 'ぇ', "che"),
        ('ぢ', 'ゃ', "ja"),
        ('ぢ', 'ゅ', "ju"),
        ('ぢ', 'ょ', "jo"),
        ('に', 'ゃ', "nya"),
        ('に', 'ゅ', "nyu"),
        ('に', 'ょ', "nyo"),
        ('ひ', 'ゃ', "hya"),
        ('ひ', 'ゅ', "hyu"),
        ('ひ', 'ょ', "hyo"),
        ('び', 'ゃ', "bya"),
        ('び', 'ゅ', "byu"),
        ('び', 'ょ', "byo"),
        ('ぴ', 'ゃ', "pya"),
        ('ぴ', 'ゅ', "pyu"),
        ('ぴ', 'ょ', "pyo"),
        ('み', 'ゃ', "mya"),
        ('み', 'ゅ', "myu"),
        ('み', 'ょ', "myo"),
        ('り', 'ゃ', "rya"),
        ('り', 'ゅ', "ryu"),
        ('り', 'ょ', "ryo"),
        ('ふ', 'ぁ', "fa"),
        ('ふ', 'ぃ', "fi"),
        ('ふ', 'ぇ', "fe"),
        ('ふ', 'ぉ', "fo"),
        ('ふ', 'ゅ', "fyu"),
        ('ゔ', 'ぁ', "va"),
        ('ゔ', 'ぃ', "vi"),
        ('ゔ', 'ぇ', "ve"),
        ('ゔ', 'ぉ', "vo"),
        ('ゔ', 'ゅ', "vyu"),
        ('て', 'ぃ', "ti"),
        ('て', 'ゅ', "tyu"),
        ('で', 'ぃ', "di"),
        ('で', 'ゅ', "dyu"),
        ('と', 'ぅ', "tu"),
        ('ど', 'ぅ', "du"),
        ('う', 'ぃ', "wi"),
        ('う', 'ぇ', "we"),
        ('う', 'ぉ', "wo"),
        ('つ', 'ぁ', "tsa"),
        ('つ', 'ぃ', "tsi"),
        ('つ', 'ぇ', "tse"),
        ('つ', 'ぉ', "tso"),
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
    fn dictionary_lookup_uses_temp_unidic() {
        let dir = std::env::temp_dir().join(format!("kordora-romanization-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("romanization")).unwrap();
        let dict = dir.join("romanization").join("unidic.tsv");
        std::fs::write(
            &dict,
            "# comment\n\n愛\tあい\tn\n東京\tトウキョウ\tn\n東\tヒガシ\tn\nあざ嗤い\tアザワライ\tv1\n〆めよっ\tシメヨッ\tvb\n",
        )
        .unwrap();

        let status = dict_status(&dir);
        assert!(status.installed);
        assert_eq!(status.entry_count, 5);
        assert!(status.size_bytes > 0);
        assert!(status.path.ends_with("unidic.tsv"));

        let out = romanize_lines(
            &[
                "東京".to_string(),
                "愛".to_string(),
                "あざ嗤い".to_string(),
                "東".to_string(),
                "〆めよった".to_string(),
            ],
            &dir,
        );
        assert_eq!(out[0], "toukyou");
        assert_eq!(out[1], "ai");
        assert_eq!(out[2], "azawarai");
        assert_eq!(out[3], "higashi");
        assert_eq!(out[4], "shimeyotta");

        let deleted = delete_dict(&dir).unwrap();
        assert!(!deleted.installed);
        assert_eq!(deleted.entry_count, 0);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn delete_missing_dict_is_ok() {
        let status = delete_dict(Path::new("missing-romanization-cache-delete")).unwrap();
        assert!(!status.installed);
        assert_eq!(status.entry_count, 0);
        assert_eq!(status.size_bytes, 0);
    }
}
