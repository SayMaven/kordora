import json
import subprocess
import sys
from pathlib import Path

import numpy as np


def emit_progress(stage: str, percent: int, message: str) -> None:
    print(
        "PROGRESS:" + json.dumps({"stage": stage, "percent": percent, "message": message}),
        file=sys.stderr,
        flush=True,
    )


def decode_audio_stereo(audio_path: str, sr: int = 44100) -> np.ndarray:
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        audio_path,
        "-ac",
        "2",
        "-ar",
        str(sr),
        "-f",
        "s16le",
        "-",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if proc.returncode != 0 or not proc.stdout:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"ffmpeg gagal mendekode audio: {err}")
    pcm = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
    return pcm.reshape(-1, 2).T


def encode_stereo_flac(stereo: np.ndarray, sr: int, output_path: Path) -> None:
    clipped = np.clip(stereo.T, -0.99, 0.99)
    pcm_i16 = (clipped * 32767.0).astype(np.int16).tobytes()
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(".tmp.flac")
    cmd = [
        "ffmpeg",
        "-y",
        "-v",
        "error",
        "-f",
        "s16le",
        "-ac",
        "2",
        "-ar",
        str(sr),
        "-i",
        "-",
        "-c:a",
        "flac",
        str(tmp_path),
    ]
    proc = subprocess.run(cmd, input=pcm_i16, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if proc.returncode != 0 or not tmp_path.exists():
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"ffmpeg gagal menyimpan instrumental: {err}")
    tmp_path.replace(output_path)


def select_torch_device(torch) -> str:
    if torch.cuda.is_available():
        return "cuda"
    if getattr(torch.backends, "mps", None) is not None and torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def _apply_demucs_model(apply_model, model, mix, device: str, stage: str, percent: int):
    apply_kwargs = {
        "shifts": 0,
        "split": True,
        "overlap": 0.25,
        "progress": False,
    }
    if device != "mps":
        return apply_model(model, mix, device=device, **apply_kwargs)[0]
    try:
        return apply_model(model, mix, device=device, **apply_kwargs)[0]
    except RuntimeError:
        emit_progress(stage, percent, "MPS fallback to CPU...")
        model.to("cpu")
        return apply_model(model, mix, device="cpu", **apply_kwargs)[0]


def generate_no_vocals(audio_path: str, require_vocals: bool = False) -> dict:
    src = Path(audio_path)
    if not src.exists():
        raise FileNotFoundError(f"File audio tidak ditemukan: {audio_path}")

    stems_dir = src.parent / "stems"
    out_path = stems_dir / "no_vocals.flac"
    vocals_path = stems_dir / "vocals.flac"
    has_no_vocals = out_path.exists() and out_path.stat().st_size > 10_000
    has_vocals = vocals_path.exists() and vocals_path.stat().st_size > 10_000

    if has_no_vocals and (has_vocals or not require_vocals):
        emit_progress("done", 100, "Memuat trek tanpa vokal dari cache...")
        return {
            "instrumentalPath": str(out_path),
            "vocalsPath": str(vocals_path) if has_vocals else None,
            "cached": True,
        }

    try:
        import torch
        from demucs.apply import apply_model
        from demucs.pretrained import get_model
    except ImportError as exc:
        raise RuntimeError(
            "Demucs belum terpasang di environment Python Kordora."
        ) from exc

    device = select_torch_device(torch)
    emit_progress("load", 18, f"Memuat pemisah vokal htdemucs ({device.upper()})...")
    model = get_model("htdemucs")
    model.to(device)
    model.eval()

    model_sr = int(getattr(model, "samplerate", 44100))
    emit_progress("decode", 32, "Mendekode audio stereo...")
    stereo_np = decode_audio_stereo(audio_path, sr=model_sr)
    wav = torch.from_numpy(stereo_np.copy())

    ref = wav.mean(0)
    wav_std = ref.std().clamp(min=1e-6)
    wav_norm = (wav - ref.mean()) / wav_std

    emit_progress("separate", 55, f"Memisahkan vokal & instrumen ({device.upper()})...")
    with torch.no_grad():
        sources = _apply_demucs_model(
            apply_model,
            model,
            wav_norm.unsqueeze(0),
            device,
            stage="separate",
            percent=55,
        )
    sources = sources * wav_std + ref.mean()

    source_names = list(getattr(model, "sources", ["drums", "bass", "other", "vocals"]))
    no_vocals = torch.zeros_like(sources[0])
    vocals_stem = None
    for idx, name in enumerate(source_names):
        if name == "vocals":
            vocals_stem = sources[idx]
        else:
            no_vocals = no_vocals + sources[idx]

    emit_progress("encode", 86, "Menyimpan trek instrumental & vokal...")
    encode_stereo_flac(no_vocals.cpu().numpy(), model_sr, out_path)
    saved_vocals: str | None = None
    if vocals_stem is not None:
        encode_stereo_flac(vocals_stem.cpu().numpy(), model_sr, vocals_path)
        saved_vocals = str(vocals_path)

    emit_progress("done", 100, "Pemisahan vokal & instrumen selesai.")
    return {
        "instrumentalPath": str(out_path),
        "vocalsPath": saved_vocals,
        "cached": False,
    }


def main() -> None:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8")
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: separate_karaoke.py <audio_path> [--require-vocals]"}))
        sys.exit(1)

    require_vocals = "--require-vocals" in sys.argv[2:]
    try:
        res = generate_no_vocals(sys.argv[1], require_vocals=require_vocals)
        print(json.dumps(res, ensure_ascii=True))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=True))
        sys.exit(1)


if __name__ == "__main__":
    main()
