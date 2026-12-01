import json
import os
import re
import sys
from pathlib import Path


def emit_progress(stage: str, percent: int, message: str) -> None:
    print(
        "PROGRESS:" + json.dumps({"stage": stage, "percent": percent, "message": message}),
        file=sys.stderr,
        flush=True,
    )


def format_lrc_timestamp(seconds: float) -> str:
    sec = max(0.0, float(seconds))
    mins = int(sec // 60)
    rem = sec - mins * 60
    return f"[{mins:02d}:{rem:05.2f}]"


def find_vocal_stem(audio_path: Path) -> Path | None:
    stems_dir = audio_path.parent / "stems"
    if not stems_dir.exists():
        return None
    for candidate in stems_dir.rglob("vocals.*"):
        if candidate.suffix.lower() in {".wav", ".flac", ".mp3", ".ogg", ".opus"}:
            return candidate
    return None


def clean_line_for_alignment(line: str) -> str:
    # Remove parenthetical cues/tags for cleaner phonetic alignment while preserving original text for output
    cleaned = re.sub(r"^\s*\[[^\]]*\]\s*", "", line)
    cleaned = cleaned.strip()
    # Unwrap parentheses like "(Hanya satu pintaku)" -> "Hanya satu pintaku"
    if cleaned.startswith("(") and cleaned.endswith(")") and len(cleaned) > 2:
        cleaned = cleaned[1:-1].strip()
    return cleaned


def detect_language_hint(lines: list[str], explicit_lang: str | None) -> str | None:
    if explicit_lang and explicit_lang != "auto":
        return explicit_lang
    sample = " ".join(lines)
    if re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", sample):
        return "ja"
    return None


def align_plain_lyrics(
    audio_path: str,
    plain_lyrics: str,
    model_name: str = "small",
    language: str | None = None,
    use_vad: bool = True,
) -> dict:
    try:
        import stable_whisper
    except ImportError as exc:
        raise RuntimeError(
            "Paket 'stable-ts' belum terpasang di Python environment Kordora."
        ) from exc

    raw_lines = [line.strip() for line in plain_lyrics.splitlines() if line.strip()]
    if not raw_lines:
        raise ValueError("Teks lirik kosong.")

    align_lines = [clean_line_for_alignment(line) or line for line in raw_lines]
    align_text = "\n".join(align_lines)

    audio_file = Path(audio_path)
    vocal_stem = find_vocal_stem(audio_file)
    target_audio = str(vocal_stem) if vocal_stem is not None else str(audio_file)
    used_vocal_stem = vocal_stem is not None

    emit_progress("load_model", 20, f"Memuat model stable-ts ({model_name})...")
    cache_root = os.environ.get("KORDORA_CACHE_DIR")
    whisper_dir = str(Path(cache_root) / "whisper") if cache_root else None
    model = (
        stable_whisper.load_model(model_name, download_root=whisper_dir)
        if whisper_dir
        else stable_whisper.load_model(model_name)
    )

    lang = detect_language_hint(align_lines, language)
    emit_progress("align", 50, "Menyelaraskan lirik dengan audio...")
    result = model.align(
        target_audio,
        align_text,
        language=lang,
        original_split=True,
        vad=use_vad,
    )

    emit_progress("format", 90, "Menyusun format LRC...")
    lrc_lines: list[str] = []
    last_ts = 0.0
    for idx, orig_line in enumerate(raw_lines):
        if idx < len(result.segments):
            ts = float(result.segments[idx].start)
            if ts < last_ts:
                ts = last_ts + 0.1
        else:
            ts = last_ts + 2.0
        last_ts = ts
        lrc_lines.append(f"{format_lrc_timestamp(ts)} {orig_line}")

    emit_progress("done", 100, "Sinkronisasi lirik selesai.")
    return {
        "syncedLrc": "\n".join(lrc_lines),
        "lineCount": len(lrc_lines),
        "model": model_name,
        "usedVocalStem": used_vocal_stem,
        "language": lang or "auto",
    }


def main() -> None:
    if len(sys.argv) < 3:
        print(
            json.dumps(
                {
                    "error": "Usage: align_lyrics.py <audio_path> <lyrics_txt_path> [--model small] [--language auto] [--no-vad]"
                }
            )
        )
        sys.exit(1)

    audio_path = str(Path(sys.argv[1]))
    lyrics_path = Path(sys.argv[2])
    plain_lyrics = lyrics_path.read_text(encoding="utf-8")

    model_name = "small"
    language: str | None = None
    use_vad = True

    args = sys.argv[3:]
    i = 0
    while i < len(args):
        if args[i] == "--model" and i + 1 < len(args):
            model_name = args[i + 1]
            i += 2
        elif args[i] == "--language" and i + 1 < len(args):
            language = args[i + 1]
            i += 2
        elif args[i] == "--no-vad":
            use_vad = False
            i += 1
        else:
            i += 1

    try:
        output = align_plain_lyrics(
            audio_path,
            plain_lyrics,
            model_name=model_name,
            language=language,
            use_vad=use_vad,
        )
        print(json.dumps(output, ensure_ascii=False))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
