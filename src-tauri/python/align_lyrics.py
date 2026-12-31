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


def detect_language_hint(
    lines: list[str], explicit_lang: str | None, model=None, audio_path: str | None = None
) -> str:
    if explicit_lang and explicit_lang != "auto":
        return explicit_lang
    sample = " ".join(lines)
    if re.search(r"[\u3040-\u30ff]", sample):
        return "ja"
    if re.search(r"[\uac00-\ud7af]", sample):
        return "ko"
    if re.search(r"[\u4e00-\u9fff\u3400-\u4dbf]", sample):
        return "zh"
    if model is not None and audio_path is not None:
        try:
            import whisper

            audio = whisper.load_audio(audio_path)
            # Sample around 20s-50s where vocals are likely present (fallback to start if short)
            sr = whisper.audio.SAMPLE_RATE
            offset = min(len(audio) // 3, 20 * sr)
            segment = whisper.pad_or_trim(audio[offset:])
            mel = whisper.log_mel_spectrogram(segment, n_mels=model.dims.n_mels).to(model.device)
            _, probs = model.detect_language(mel)
            if probs:
                best_lang = max(probs, key=probs.get)
                if best_lang:
                    return str(best_lang)
        except Exception:
            pass
    return "id"


def align_plain_lyrics(
    audio_path: str,
    plain_lyrics: str,
    model_name: str = "small",
    language: str | None = None,
    use_vad: bool = False,
) -> dict:
    try:
        import stable_whisper
    except ImportError as exc:
        raise RuntimeError(
            "Paket 'stable-ts' belum terpasang di Python environment Kordora."
        ) from exc

    raw_lines = []
    for line in plain_lyrics.splitlines():
        # Strip existing LRC timestamps like [00:16.06] and skip pure metadata tags like [ti:...]
        stripped = re.sub(r"^\s*(?:\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\]\s*)+", "", line).strip()
        if not stripped:
            continue
        if re.match(r"^\[(?:ti|ar|al|by|offset|re|ve|kana)\s*:.*\]$", stripped, re.IGNORECASE):
            continue
        raw_lines.append(stripped)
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

    lang = detect_language_hint(align_lines, language, model=model, audio_path=target_audio)
    emit_progress("align", 50, f"Menyelaraskan lirik dengan audio (bahasa: {lang})...")
    result = model.align(
        target_audio,
        align_text,
        language=lang,
        original_split=True,
        vad=use_vad,
    )

    emit_progress("format", 90, "Menyusun format LRC & word timestamps...")
    lrc_lines: list[str] = []
    timed_lines: list[dict] = []
    has_word_sync = False
    last_ts = 0.0
    for idx, orig_line in enumerate(raw_lines):
        seg = result.segments[idx] if idx < len(result.segments) else None
        if seg is not None:
            ts = float(seg.start)
            if ts < last_ts:
                ts = last_ts + 0.1
            seg_end = float(getattr(seg, "end", ts + 2.0))
            if seg_end <= ts:
                seg_end = ts + 0.5
        else:
            ts = last_ts + 2.0
            seg_end = ts + 2.0
        last_ts = ts
        lrc_lines.append(f"{format_lrc_timestamp(ts)} {orig_line}")

        parts: list[dict] = []
        raw_words = getattr(seg, "words", None) if seg is not None else None
        if raw_words:
            for w in raw_words:
                w_text = str(getattr(w, "word", "") or "")
                if not w_text or not w_text.strip():
                    continue
                if not parts:
                    w_text = w_text.lstrip()
                w_start = max(ts, float(getattr(w, "start", ts)))
                w_end = max(w_start, float(getattr(w, "end", w_start)))
                start_ms = int(round(w_start * 1000.0))
                dur_ms = int(round((w_end - w_start) * 1000.0))
                parts.append(
                    {
                        "startMs": start_ms,
                        "durMs": dur_ms,
                        "text": w_text,
                        "bg": False,
                    }
                )

        # Verify we truly have >= 2 distinct positive-duration parts
        valid_starts = {
            p["startMs"] for p in parts if p["durMs"] > 0 and p["text"].strip()
        }
        line_word_synced = len(valid_starts) >= 2
        if line_word_synced:
            has_word_sync = True

        # Keep original text cleanly if word parts are not usable
        line_start_ms = int(round(ts * 1000.0))
        line_dur_ms = max(100, int(round((seg_end - ts) * 1000.0)))
        timed_lines.append(
            {
                "startMs": line_start_ms,
                "durMs": line_dur_ms,
                "text": orig_line,
                "parts": parts if line_word_synced else [],
                "romanization": None,
                "section": None,
                "instrumental": False,
            }
        )

    sync_type = "word" if has_word_sync else "line"
    emit_progress("done", 100, "Sinkronisasi lirik selesai.")
    return {
        "syncedLrc": "\n".join(lrc_lines),
        "lineCount": len(lrc_lines),
        "model": model_name,
        "usedVocalStem": used_vocal_stem,
        "language": lang or "auto",
        "syncType": sync_type,
        "timedLines": timed_lines if has_word_sync else [],
    }


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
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
    use_vad = False

    args = sys.argv[3:]
    i = 0
    while i < len(args):
        if args[i] == "--model" and i + 1 < len(args):
            model_name = args[i + 1]
            i += 2
        elif args[i] == "--language" and i + 1 < len(args):
            language = args[i + 1]
            i += 2
        elif args[i] == "--vad":
            use_vad = True
            i += 1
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
        print(json.dumps(output, ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
