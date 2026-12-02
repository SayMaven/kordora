import json
import os
import sys
from pathlib import Path


def emit_progress(stage: str, percent: int, message: str) -> None:
    print(
        "PROGRESS:" + json.dumps({"stage": stage, "percent": percent, "message": message}),
        file=sys.stderr,
        flush=True,
    )


def download_model(model_key: str) -> dict:
    cache_root = os.environ.get("KORDORA_CACHE_DIR")

    if model_key == "btc":
        emit_progress("download", 15, "Mengunduh model Analisis Chord AI...")
        from transformers import AutoModel

        AutoModel.from_pretrained(
            "puar-playground/btc-chord",
            trust_remote_code=True,
        )
        emit_progress("done", 100, "Model Analisis Chord AI siap digunakan.")
        return {"downloaded": model_key}

    if model_key == "crema":
        import urllib.request

        emit_progress("download", 15, "Mengunduh model CREMA ONNX...")
        onnx_dir = Path(cache_root) / "onnx" if cache_root else Path.home() / ".cache" / "kordora" / "onnx"
        onnx_dir.mkdir(parents=True, exist_ok=True)
        dest = onnx_dir / "crema_chords.onnx"
        tmp = dest.with_suffix(".onnx.tmp")
        url = "https://huggingface.co/thebluescreen/crema-chords-onnx/resolve/main/crema_chords.onnx"
        urllib.request.urlretrieve(url, tmp)
        tmp.replace(dest)
        emit_progress("done", 100, "Model CREMA ONNX siap digunakan.")
        return {"downloaded": model_key}

    if model_key == "demucs":
        emit_progress("download", 15, "Mengunduh model Pemisah Instrumen & Vokal...")
        from demucs.pretrained import get_model

        get_model("htdemucs")
        emit_progress("done", 100, "Model Pemisah Instrumen siap digunakan.")
        return {"downloaded": model_key}

    if model_key.startswith("whisper:"):
        size = model_key.split(":", 1)[1].strip() or "small"
        emit_progress("download", 15, f"Mengunduh model Sinkronisasi Lirik ({size})...")
        import stable_whisper

        whisper_dir = str(Path(cache_root) / "whisper") if cache_root else None
        if whisper_dir:
            Path(whisper_dir).mkdir(parents=True, exist_ok=True)
            stable_whisper.load_model(size, download_root=whisper_dir)
        else:
            stable_whisper.load_model(size)

        emit_progress("download", 85, "Menyiapkan modul deteksi suara vokal...")
        try:
            import torch

            torch.hub.load("snakers4/silero-vad", "silero_vad", trust_repo=True)
        except Exception:
            pass

        emit_progress("done", 100, f"Model Sinkronisasi Lirik ({size}) siap digunakan.")
        return {"downloaded": model_key}

    raise ValueError(f"Model tidak dikenal: {model_key}")


def main() -> None:
    if len(sys.argv) < 3 or sys.argv[1] != "download":
        print(json.dumps({"error": "Usage: manage_models.py download <btc|demucs|whisper:small>"}))
        sys.exit(1)

    model_key = sys.argv[2].strip()
    try:
        res = download_model(model_key)
        print(json.dumps(res))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
