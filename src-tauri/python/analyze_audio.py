#!/usr/bin/env python3
"""
Kordora Audio Analyzer:
- High-Accuracy AI Mode: Hugging Face `puar-playground/btc-chord` (Bi-Directional Transformer, 170 chords)
- Fast Fallback Mode: ffmpeg + numpy beat-synchronous chroma DSP
Outputs JSON to stdout.
"""

import json
import math
import os
import subprocess
import sys
from pathlib import Path

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

import numpy as np


def emit_progress(stage: str, percent: int, message: str) -> None:
    payload = json.dumps({"stage": stage, "percent": percent, "message": message})
    sys.stderr.write(f"PROGRESS:{payload}\n")
    sys.stderr.flush()

NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

MAJOR_PROFILE = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR_PROFILE = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
MAJOR_PROFILE /= np.linalg.norm(MAJOR_PROFILE)
MINOR_PROFILE /= np.linalg.norm(MINOR_PROFILE)

CHORD_TEMPLATES = {
    "": np.array([1.0, 0.0, 0.0, 0.0, 0.85, 0.0, 0.0, 0.75, 0.0, 0.0, 0.0, 0.0]),
    "m": np.array([1.0, 0.0, 0.0, 0.85, 0.0, 0.0, 0.0, 0.75, 0.0, 0.0, 0.0, 0.0]),
    "7": np.array([1.0, 0.0, 0.0, 0.0, 0.80, 0.0, 0.0, 0.65, 0.0, 0.0, 0.60, 0.0]),
    "m7": np.array([1.0, 0.0, 0.0, 0.80, 0.0, 0.0, 0.0, 0.65, 0.0, 0.0, 0.60, 0.0]),
    "maj7": np.array([1.0, 0.0, 0.0, 0.0, 0.80, 0.0, 0.0, 0.65, 0.0, 0.0, 0.0, 0.60]),
    "sus4": np.array([1.0, 0.0, 0.0, 0.0, 0.0, 0.80, 0.0, 0.75, 0.0, 0.0, 0.0, 0.0]),
    "dim": np.array([1.0, 0.0, 0.0, 0.85, 0.0, 0.0, 0.80, 0.0, 0.0, 0.0, 0.0, 0.0]),
}

HARTE_QUALITY_MAP = {
    "maj": "",
    "min": "m",
    "dim": "dim",
    "aug": "aug",
    "7": "7",
    "maj7": "maj7",
    "min7": "m7",
    "minmaj7": "mMaj7",
    "dim7": "dim7",
    "hdim7": "m7b5",
    "maj6": "6",
    "min6": "m6",
    "sus2": "sus2",
    "sus4": "sus4",
    "9": "9",
    "maj9": "maj9",
    "min9": "m9",
}


def harte_to_guitar_chord(harte: str) -> str:
    raw = (harte or "").strip()
    if not raw or raw in ("N", "X", "N.C."):
        return "N.C."
    if ":" not in raw:
        return raw.split("/")[0]
    root, rest = raw.split(":", 1)
    qual_part = rest.split("(")[0].split("/")[0].strip()
    suffix = HARTE_QUALITY_MAP.get(qual_part, qual_part)
    return f"{root}{suffix}"


def decode_audio_pcm(audio_path: str, sr: int = 22050) -> np.ndarray:
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        audio_path,
        "-ac",
        "1",
        "-ar",
        str(sr),
        "-f",
        "s16le",
        "-",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    if proc.returncode != 0 or not proc.stdout:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"ffmpeg failed to decode audio: {err}")
    return np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0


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
        raise RuntimeError(f"ffmpeg failed to decode stereo audio: {err}")
    pcm = np.frombuffer(proc.stdout, dtype=np.int16).astype(np.float32) / 32768.0
    n_frames = len(pcm) // 2
    return pcm[: n_frames * 2].reshape(n_frames, 2).T


def _has_local_hf_snapshot(repo_id: str) -> bool:
    hf_home = os.environ.get("HF_HOME")
    base = Path(hf_home) if hf_home else (Path.home() / ".cache" / "huggingface")
    snaps = base / "hub" / f"models--{repo_id.replace('/', '--')}" / "snapshots"
    try:
        return snaps.is_dir() and any(snaps.iterdir())
    except OSError:
        return False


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


def _has_local_demucs() -> bool:
    if _has_local_hf_snapshot("adefossez/HTDemucs"):
        return True
    torch_home = os.environ.get("TORCH_HOME")
    base = Path(torch_home) if torch_home else (Path.home() / ".cache" / "torch")
    ckpt = base / "hub" / "checkpoints"
    try:
        return ckpt.is_dir() and any(ckpt.iterdir())
    except OSError:
        return False


def separate_harmonic_stem(
    audio_path: str,
    cache_dir: Path | None = None,
    target_sr: int = 22050,
) -> np.ndarray | None:
    if cache_dir is not None:
        cached_npy = cache_dir / f"harmonic_{target_sr}.npy"
        if cached_npy.is_file():
            try:
                emit_progress("demucs", 65, "Memuat stem harmonik dari cache...")
                return np.load(str(cached_npy)).astype(np.float32)
            except Exception:
                pass

    if not _has_local_demucs():
        emit_progress(
            "demucs",
            30,
            "Model Demucs belum diunduh — memakai audio penuh (unduh di Pengaturan untuk pemisahan stem).",
        )
        return None

    try:
        import julius
        import torch
        from demucs.apply import apply_model
        from demucs.pretrained import get_model
    except ImportError:
        return None

    device = select_torch_device(torch)
    emit_progress("demucs", 28, f"Memuat model htdemucs ({device.upper()})...")
    model = get_model("htdemucs")
    model.to(device)
    model.eval()

    model_sr = int(getattr(model, "samplerate", 44100))
    stereo_np = decode_audio_stereo(audio_path, sr=model_sr)
    wav = torch.from_numpy(stereo_np.copy())

    ref = wav.mean(0)
    wav_std = ref.std().clamp(min=1e-6)
    wav_norm = (wav - ref.mean()) / wav_std

    emit_progress(
        "demucs",
        38,
        f"Memisahkan vokal & drum (htdemucs · {device.upper()})...",
    )
    with torch.no_grad():
        sources = _apply_demucs_model(
            apply_model,
            model,
            wav_norm.unsqueeze(0),
            device,
            stage="demucs",
            percent=38,
        )
    sources = sources * wav_std + ref.mean()

    source_names = list(getattr(model, "sources", ["drums", "bass", "other", "vocals"]))
    harmonic_stereo = torch.zeros_like(sources[0])
    for stem_name in ("bass", "other"):
        if stem_name in source_names:
            idx = source_names.index(stem_name)
            harmonic_stereo = harmonic_stereo + sources[idx]

    harmonic_mono = harmonic_stereo.mean(dim=0).cpu()
    if model_sr != target_sr:
        harmonic_mono = julius.resample_frac(harmonic_mono, model_sr, target_sr)

    result = harmonic_mono.numpy().astype(np.float32)
    if cache_dir is not None:
        try:
            cache_dir.mkdir(parents=True, exist_ok=True)
            np.save(str(cache_dir / f"harmonic_{target_sr}.npy"), result)
            # Also save stereo no_vocals.flac so Karaoke / Vocal-off mode is instant later
            no_vocals_path = cache_dir / "no_vocals.flac"
            if not no_vocals_path.exists():
                no_vocals_stereo = torch.zeros_like(sources[0])
                for s_idx, s_name in enumerate(source_names):
                    if s_name != "vocals":
                        no_vocals_stereo = no_vocals_stereo + sources[s_idx]
                clipped = np.clip(no_vocals_stereo.cpu().numpy().T, -0.99, 0.99)
                pcm_i16 = (clipped * 32767.0).astype(np.int16).tobytes()
                tmp_flac = no_vocals_path.with_suffix(".tmp.flac")
                proc = subprocess.run(
                    [
                        "ffmpeg",
                        "-y",
                        "-v",
                        "error",
                        "-f",
                        "s16le",
                        "-ac",
                        "2",
                        "-ar",
                        str(model_sr),
                        "-i",
                        "-",
                        "-c:a",
                        "flac",
                        str(tmp_flac),
                    ],
                    input=pcm_i16,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    check=False,
                )
                if proc.returncode == 0 and tmp_flac.exists():
                    tmp_flac.replace(no_vocals_path)

            # Also save stereo vocals.flac so Whisper Align can reuse clean vocals later
            vocals_path = cache_dir / "vocals.flac"
            if not vocals_path.exists() and "vocals" in source_names:
                v_idx = source_names.index("vocals")
                v_clipped = np.clip(sources[v_idx].cpu().numpy().T, -0.99, 0.99)
                v_pcm_i16 = (v_clipped * 32767.0).astype(np.int16).tobytes()
                v_tmp_flac = vocals_path.with_suffix(".tmp.flac")
                v_proc = subprocess.run(
                    [
                        "ffmpeg",
                        "-y",
                        "-v",
                        "error",
                        "-f",
                        "s16le",
                        "-ac",
                        "2",
                        "-ar",
                        str(model_sr),
                        "-i",
                        "-",
                        "-c:a",
                        "flac",
                        str(v_tmp_flac),
                    ],
                    input=v_pcm_i16,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.PIPE,
                    check=False,
                )
                if v_proc.returncode == 0 and v_tmp_flac.exists():
                    v_tmp_flac.replace(vocals_path)
        except Exception:
            pass
    return result


def compute_stft_features(samples: np.ndarray, sr: int = 22050, n_fft: int = 4096, hop: int = 1024):
    window = np.hanning(n_fft).astype(np.float32)
    n_frames = max(1, 1 + (len(samples) - n_fft) // hop)
    frames = np.lib.stride_tricks.as_strided(
        samples,
        shape=(n_frames, n_fft),
        strides=(samples.strides[0] * hop, samples.strides[0]),
    )
    mag = np.abs(np.fft.rfft(frames * window, axis=1))
    freqs = np.fft.rfftfreq(n_fft, 1.0 / sr)

    log_mag = np.log1p(mag * 10.0)
    flux = np.maximum(0.0, np.diff(log_mag, axis=0, prepend=log_mag[:1])).sum(axis=1)

    chroma = np.zeros((n_frames, 12), dtype=np.float32)
    bass_chroma = np.zeros((n_frames, 12), dtype=np.float32)

    valid_mask = (freqs >= 55.0) & (freqs <= 2400.0)
    valid_idx = np.where(valid_mask)[0]
    valid_freqs = freqs[valid_idx]
    midi_floats = 69.0 + 12.0 * np.log2(valid_freqs / 440.0)
    pcs = np.round(midi_floats).astype(int) % 12

    for idx, pc, freq in zip(valid_idx, pcs, valid_freqs):
        energy = mag[:, idx] ** 1.3
        if freq >= 110.0:
            chroma[:, pc] += energy
        if freq <= 230.0:
            bass_chroma[:, pc] += energy

    return chroma, bass_chroma, flux


def estimate_bpm(flux: np.ndarray, sr: int = 22050, hop: int = 1024) -> float:
    fps = sr / hop
    env = flux - np.mean(flux)
    if np.allclose(env, 0):
        return 120.0

    min_lag = max(1, int(round(fps * 60.0 / 210.0)))
    max_lag = min(len(env) // 2, int(round(fps * 60.0 / 45.0)))
    if max_lag <= min_lag:
        return 120.0

    acf = np.correlate(env, env, mode="full")[len(env) - 1 :]
    scores = []
    for lag in range(min_lag, max_lag + 1):
        bpm = 60.0 * fps / lag
        prior = math.exp(-0.5 * ((math.log2(bpm / 100.0)) / 0.55) ** 2)
        scores.append((acf[lag] * prior, bpm))

    best_idx = max(range(len(scores)), key=lambda i: scores[i][0])
    best_lag = min_lag + best_idx
    best_bpm = scores[best_idx][1]

    if 0 < best_idx < len(scores) - 1:
        y0 = float(acf[best_lag - 1])
        y1 = float(acf[best_lag])
        y2 = float(acf[best_lag + 1])
        denom = y0 - 2.0 * y1 + y2
        if abs(denom) > 1e-9:
            delta = max(-0.5, min(0.5, 0.5 * (y0 - y2) / denom))
            best_bpm = 60.0 * fps / (best_lag + delta)

    if best_bpm > 145.0:
        half_bpm = best_bpm / 2.0
        half_lag = int(round(60.0 * fps / half_bpm))
        if min_lag <= half_lag <= max_lag and acf[half_lag] > 0.55 * acf[best_lag]:
            best_bpm = half_bpm

    return round(best_bpm, 1)


def estimate_beat_phase(flux: np.ndarray, bpm: float, sr: int = 22050, hop: int = 1024) -> float:
    fps = sr / hop
    beat_frames = (60.0 / max(40.0, bpm)) * fps
    best_phase = 0.0
    best_energy = -1.0
    for i in range(24):
        phase_frames = (i / 24) * beat_frames
        indices = np.arange(phase_frames, len(flux), beat_frames).astype(int)
        indices = indices[indices < len(flux)]
        if len(indices) == 0:
            continue
        energy = float(np.mean(flux[indices]))
        if energy > best_energy:
            best_energy = energy
            best_phase = phase_frames / fps
    return round(best_phase, 3)


def detect_key(global_chroma: np.ndarray) -> tuple[int, str, str]:
    vec = global_chroma / (np.linalg.norm(global_chroma) + 1e-8)
    best_corr = -1.0
    best_root = 0
    best_mode = "major"

    for root in range(12):
        c_maj = float(np.dot(vec, np.roll(MAJOR_PROFILE, root)))
        c_min = float(np.dot(vec, np.roll(MINOR_PROFILE, root)))
        if c_maj > best_corr:
            best_corr, best_root, best_mode = c_maj, root, "major"
        if c_min > best_corr:
            best_corr, best_root, best_mode = c_min, root, "minor"

    key_label = NOTE_NAMES[best_root] if best_mode == "major" else f"{NOTE_NAMES[best_root]}m"
    return best_root, best_mode, key_label


def refine_key_from_timeline(
    global_chroma: np.ndarray,
    timeline: list[dict],
) -> tuple[int, str, str]:
    vec = global_chroma / (np.linalg.norm(global_chroma) + 1e-8)
    triad_dur: dict[str, float] = {}
    for seg in timeline:
        triad = _base_triad(seg.get("chord", ""))
        if triad != "N.C.":
            dur = max(0.0, float(seg["end"]) - float(seg["start"]))
            triad_dur[triad] = triad_dur.get(triad, 0.0) + dur
    total_dur = max(1e-6, sum(triad_dur.values()))
    first_triad = _base_triad(timeline[0]["chord"]) if timeline else ""
    last_triad = _base_triad(timeline[-1]["chord"]) if timeline else ""

    best_score = -1e9
    best_root = 0
    best_mode = "major"
    for root in range(12):
        maj_name = NOTE_NAMES[root]
        min_name = f"{NOTE_NAMES[root]}m"
        maj_score = (
            float(np.dot(vec, np.roll(MAJOR_PROFILE, root)))
            + 0.45 * (triad_dur.get(maj_name, 0.0) / total_dur)
            + (0.12 if first_triad == maj_name else 0.0)
            + (0.10 if last_triad == maj_name else 0.0)
        )
        min_score = (
            float(np.dot(vec, np.roll(MINOR_PROFILE, root)))
            + 0.45 * (triad_dur.get(min_name, 0.0) / total_dur)
            + (0.12 if first_triad == min_name else 0.0)
            + (0.10 if last_triad == min_name else 0.0)
        )
        if maj_score > best_score:
            best_score, best_root, best_mode = maj_score, root, "major"
        if min_score > best_score:
            best_score, best_root, best_mode = min_score, root, "minor"

    key_label = NOTE_NAMES[best_root] if best_mode == "major" else f"{NOTE_NAMES[best_root]}m"
    return best_root, best_mode, key_label


def _base_triad(chord: str) -> str:
    if chord == "N.C.":
        return "N.C."
    for suf in ("m7b5", "dim7", "dim", "aug", "mMaj7", "maj9", "maj7", "m9", "m7", "m6", "m"):
        # Check root + minor/dim/aug prefix
        for root_len in (2, 1):
            if len(chord) >= root_len and chord[root_len:] == suf:
                root = chord[:root_len]
                if suf in ("m9", "m7", "m6", "m"):
                    return f"{root}m"
                if suf in ("dim7", "dim", "m7b5"):
                    return f"{root}dim"
                if suf == "aug":
                    return f"{root}aug"
                return root
    # Strip dominant/major extensions (7, 9, sus4, sus2, 6)
    for root_len in (2, 1):
        if len(chord) > root_len and chord[1] == "#" if root_len == 2 else True:
            root = chord[:root_len]
            if root in NOTE_NAMES:
                return root
    return chord


def _merge_consecutive_same(timeline: list[dict]) -> list[dict]:
    merged: list[dict] = []
    for seg in timeline:
        if merged and merged[-1]["chord"] == seg["chord"]:
            merged[-1]["end"] = seg["end"]
        else:
            merged.append(dict(seg))
    return merged


def postprocess_btc_timeline(
    timeline: list[dict], bpm: float, phase_sec: float = 0.0
) -> list[dict]:
    if not timeline:
        return timeline

    beat_dur = 60.0 / max(40.0, bpm)
    hard_min_dur = min(0.65, 0.72 * beat_dur)
    sandwich_min_dur = max(0.75, 1.15 * beat_dur)

    # 1. Drop leading N.C. silence if followed by real chords
    items = [dict(s) for s in timeline]
    if len(items) > 1 and items[0]["chord"] == "N.C.":
        items = items[1:]

    # 2. Absorb micro-glitches (< hard_min_dur) and short A->B->A sandwich glitches (< sandwich_min_dur),
    # while preserving valid A->B->C passing chords >= hard_min_dur
    changed = True
    while changed and len(items) > 1:
        changed = False
        target_idx = None
        for i in range(len(items)):
            dur = items[i]["end"] - items[i]["start"]
            if dur < hard_min_dur:
                target_idx = i
                break
            if 0 < i < len(items) - 1 and dur < sandwich_min_dur:
                if _base_triad(items[i - 1]["chord"]) == _base_triad(items[i + 1]["chord"]):
                    target_idx = i
                    break

        if target_idx is None:
            break

        changed = True
        if target_idx == 0:
            items[1]["start"] = items[0]["start"]
            items.pop(0)
        elif target_idx == len(items) - 1:
            items[-2]["end"] = items[-1]["end"]
            items.pop()
        else:
            prev_seg = items[target_idx - 1]
            next_seg = items[target_idx + 1]
            if prev_seg["chord"] == next_seg["chord"]:
                prev_seg["end"] = next_seg["end"]
                items.pop(target_idx + 1)
                items.pop(target_idx)
            elif (prev_seg["end"] - prev_seg["start"]) >= (next_seg["end"] - next_seg["start"]):
                prev_seg["end"] = items[target_idx]["end"]
                items.pop(target_idx)
            else:
                next_seg["start"] = items[target_idx]["start"]
                items.pop(target_idx)

        items = _merge_consecutive_same(items)

    # 3. Collapse consecutive quality splits (e.g. Em + Em7, Bm7 + Bm, C + C7)
    split_thresh = 1.35 * beat_dur
    collapsed: list[dict] = []
    for seg in items:
        if collapsed and _base_triad(collapsed[-1]["chord"]) == _base_triad(seg["chord"]):
            prev_dur = collapsed[-1]["end"] - collapsed[-1]["start"]
            cur_dur = seg["end"] - seg["start"]
            if min(prev_dur, cur_dur) < split_thresh or prev_dur + cur_dur < 4.5 * beat_dur:
                # Keep the label of the longer segment
                if cur_dur > prev_dur:
                    collapsed[-1]["chord"] = seg["chord"]
                collapsed[-1]["end"] = seg["end"]
                continue
        collapsed.append(seg)

    # 4. Snap segment boundaries to the musical beat grid (full beat, or half-beat for syncopation)
    # while keeping every segment >= 0.45 * beat_dur so fast passing chords aren't collapsed.
    min_seg_dur = 0.45 * beat_dur
    for i in range(len(collapsed) - 1):
        t_raw = collapsed[i]["end"]
        k_beat = round((t_raw - phase_sec) / beat_dur)
        t_beat = phase_sec + k_beat * beat_dur
        if abs(t_raw - t_beat) <= 0.35 * beat_dur:
            t_snap = round(t_beat, 2)
        else:
            k_half = round((t_raw - phase_sec) / (0.5 * beat_dur))
            t_snap = round(phase_sec + k_half * (0.5 * beat_dur), 2)

        if (
            t_snap - collapsed[i]["start"] >= min_seg_dur
            and collapsed[i + 1]["end"] - t_snap >= min_seg_dur
        ):
            collapsed[i]["end"] = t_snap
            collapsed[i + 1]["start"] = t_snap

    # Recompute beat numbers cleanly relative to beat phase
    for seg in collapsed:
        seg["beat"] = max(1, int(round((seg["start"] - phase_sec) / beat_dur)) + 1)

    return collapsed


def run_btc_transformer(
    samples: np.ndarray, bpm: float, phase_sec: float = 0.0, large_voca: bool = True
) -> list[dict] | None:
    if not _has_local_hf_snapshot("puar-playground/btc-chord"):
        return None
    try:
        from transformers import AutoConfig, AutoModel
    except ImportError:
        return None

    cfg = AutoConfig.from_pretrained(
        "puar-playground/btc-chord",
        trust_remote_code=True,
        large_voca=large_voca,
    )
    model = AutoModel.from_pretrained(
        "puar-playground/btc-chord",
        config=cfg,
        trust_remote_code=True,
    )
    raw_preds = model.predict(samples)

    beat_dur = 60.0 / max(40.0, bpm)
    timeline: list[dict] = []

    for seg in raw_preds:
        start = round(float(seg["start"]), 2)
        end = round(float(seg["end"]), 2)
        if end - start < 0.15:
            continue
        chord = harte_to_guitar_chord(seg["chord"])
        if chord == "N.C." and timeline:
            continue
        beat_num = max(1, int(round(start / beat_dur)) + 1)

        if timeline and timeline[-1]["chord"] == chord:
            timeline[-1]["end"] = end
        else:
            timeline.append(
                {
                    "start": start,
                    "end": end,
                    "chord": chord,
                    "beat": beat_num,
                    "confidence": 0.88,
                }
            )
    return postprocess_btc_timeline(timeline, bpm, phase_sec=phase_sec)


CREMA_ROOTS = ["A", "A#", "B", "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#"]
CREMA_QUALITIES = [
    "7",
    "aug",
    "dim",
    "dim7",
    "hdim7",
    "maj",
    "maj6",
    "maj7",
    "min",
    "min6",
    "min7",
    "minmaj7",
    "sus2",
    "sus4",
]
CREMA_LABELS = sorted([f"{r}:{q}" for r in CREMA_ROOTS for q in CREMA_QUALITIES] + ["N", "X"])
CREMA_ONNX_URL = (
    "https://huggingface.co/thebluescreen/crema-chords-onnx/resolve/main/crema_chords.onnx"
)


def resolve_crema_onnx_path(auto_download: bool = False) -> Path | None:
    cache_root = os.environ.get("KORDORA_CACHE_DIR")
    if cache_root:
        onnx_path = Path(cache_root) / "onnx" / "crema_chords.onnx"
    else:
        onnx_path = Path.home() / ".cache" / "kordora" / "onnx" / "crema_chords.onnx"
    if onnx_path.exists() and onnx_path.stat().st_size > 1_000_000:
        return onnx_path
    if not auto_download:
        return None
    try:
        import urllib.request

        onnx_path.parent.mkdir(parents=True, exist_ok=True)
        tmp_path = onnx_path.with_suffix(".onnx.tmp")
        urllib.request.urlretrieve(CREMA_ONNX_URL, tmp_path)
        tmp_path.replace(onnx_path)
        return onnx_path
    except Exception:
        return None


def run_crema_onnx(
    audio_path: str,
    bpm: float,
    phase_sec: float = 0.0,
    harmonic_22k: np.ndarray | None = None,
    auto_download: bool = False,
) -> list[dict] | None:
    try:
        import onnxruntime as ort
    except ImportError:
        return None

    model_path = resolve_crema_onnx_path(auto_download=auto_download)
    if model_path is None:
        return None

    if harmonic_22k is not None and len(harmonic_22k) > 0:
        import librosa

        samples_44k = librosa.resample(
            harmonic_22k.astype(np.float32), orig_sr=22050, target_sr=44100
        )
    else:
        samples_44k = decode_audio_pcm(audio_path, sr=44100)

    if len(samples_44k) < 4096:
        return None

    max_abs = float(np.max(np.abs(samples_44k)))
    if max_abs > 1.0:
        samples_44k = samples_44k / max_abs

    sess = ort.InferenceSession(str(model_path), providers=["CPUExecutionProvider"])
    input_name = sess.get_inputs()[0].name
    outputs = sess.run(None, {input_name: samples_44k.astype(np.float32)[None, :]})
    chord_probs = outputs[0]  # [T, 170]
    if chord_probs.ndim != 2 or chord_probs.shape[1] != len(CREMA_LABELS):
        return None

    frame_dur = 4096.0 / 44100.0
    beat_dur = 60.0 / max(40.0, bpm)
    timeline: list[dict] = []

    for t_idx in range(chord_probs.shape[0]):
        best_idx = int(np.argmax(chord_probs[t_idx]))
        conf = float(chord_probs[t_idx, best_idx])
        chord = harte_to_guitar_chord(CREMA_LABELS[best_idx])
        start = round(t_idx * frame_dur, 2)
        end = round((t_idx + 1) * frame_dur, 2)
        if chord == "N.C." and timeline:
            continue
        beat_num = max(1, int(round((start - phase_sec) / beat_dur)) + 1)
        if timeline and timeline[-1]["chord"] == chord:
            timeline[-1]["end"] = end
            timeline[-1]["confidence"] = round(
                (timeline[-1]["confidence"] * 0.8) + (conf * 0.2), 2
            )
        else:
            timeline.append(
                {
                    "start": start,
                    "end": end,
                    "chord": chord,
                    "beat": beat_num,
                    "confidence": round(max(0.35, min(0.95, conf)), 2),
                }
            )

    return postprocess_btc_timeline(timeline, bpm, phase_sec=phase_sec)


def diatonic_chord_set(key_root: int, mode: str) -> set[str]:
    if mode == "major":
        specs = [(0, ""), (2, "m"), (4, "m"), (5, ""), (7, ""), (7, "7"), (9, "m")]
    else:
        specs = [(0, "m"), (3, ""), (5, "m"), (7, "m"), (7, ""), (8, ""), (10, "")]
    return {f"{NOTE_NAMES[(key_root + iv) % 12]}{suf}" for iv, suf in specs}


def run_dsp_fallback(
    chroma: np.ndarray,
    bass_chroma: np.ndarray,
    duration_sec: float,
    bpm: float,
    phase_sec: float,
    key_root: int,
    key_mode: str,
    sr: int = 22050,
    hop: int = 1024,
) -> list[dict]:
    fps = sr / hop
    beat_dur = 60.0 / max(40.0, bpm)
    step_dur = beat_dur * 2.0
    n_steps = max(1, int(math.ceil(max(0.0, duration_sec - phase_sec) / step_dur)))
    diatonic = diatonic_chord_set(key_root, key_mode)

    catalog = []
    for root in range(12):
        for suf, tmpl in CHORD_TEMPLATES.items():
            label = f"{NOTE_NAMES[root]}{suf}"
            rotated = np.roll(tmpl, root)
            contrast = np.where(rotated > 0, rotated, -0.40)
            norm_tmpl = contrast / (np.linalg.norm(rotated) + 1e-8)
            catalog.append((label, norm_tmpl, root, suf))

    n_states = len(catalog)
    emission = np.zeros((n_steps, n_states), dtype=np.float32)

    for s_idx in range(n_steps):
        t0 = phase_sec + s_idx * step_dur
        t1 = min(duration_sec, phase_sec + (s_idx + 1) * step_dur)
        f0 = min(len(chroma) - 1, int(t0 * fps))
        f1 = max(f0 + 1, min(len(chroma), int(t1 * fps)))
        norm_c = np.mean(chroma[f0:f1], axis=0)
        norm_c = norm_c / (np.linalg.norm(norm_c) + 1e-8)
        norm_b = np.mean(bass_chroma[f0:f1], axis=0)
        norm_b = norm_b / (np.linalg.norm(norm_b) + 1e-8)

        for c_idx, (label, tmpl, root, suf) in enumerate(catalog):
            sim = float(np.dot(norm_c, tmpl))
            bass_bonus = 0.30 * float(norm_b[root])
            diatonic_bonus = 0.16 if label in diatonic else 0.0
            simplicity = 0.14 if suf in ("", "m") else (0.06 if suf in ("7", "m7") else 0.0)
            emission[s_idx, c_idx] = sim + bass_bonus + diatonic_bonus + simplicity

    dp = np.zeros_like(emission)
    back = np.zeros((n_steps, n_states), dtype=np.int32)
    dp[0] = emission[0]
    for t in range(1, n_steps):
        prev_best_idx = int(np.argmax(dp[t - 1]))
        prev_best_val = dp[t - 1, prev_best_idx]
        for s in range(n_states):
            stay_val = dp[t - 1, s] + 0.09
            if stay_val >= prev_best_val:
                dp[t, s] = stay_val + emission[t, s]
                back[t, s] = s
            else:
                dp[t, s] = prev_best_val + emission[t, s]
                back[t, s] = prev_best_idx

    path = [0] * n_steps
    path[-1] = int(np.argmax(dp[-1]))
    for t in range(n_steps - 1, 0, -1):
        path[t - 1] = int(back[t, path[t]])

    timeline = []
    for s_idx, c_idx in enumerate(path):
        label = catalog[c_idx][0]
        conf = max(0.35, min(0.95, round(float(emission[s_idx, c_idx]) / 1.15, 2)))
        t0 = round(phase_sec + s_idx * step_dur, 2)
        t1 = round(min(duration_sec, phase_sec + (s_idx + 1) * step_dur), 2)
        if timeline and timeline[-1]["chord"] == label:
            timeline[-1]["end"] = t1
        else:
            timeline.append(
                {"start": t0, "end": t1, "chord": label, "beat": s_idx * 2 + 1, "confidence": conf}
            )
    return timeline


def analyze(
    audio_path: str,
    use_demucs: bool = False,
    preferred_engine: str = "btc-transformer",
    btc_large_voca: bool = True,
) -> dict:
    emit_progress("decode", 10, "Mendekode audio...")
    mix_samples = decode_audio_pcm(audio_path, sr=22050)
    duration_sec = len(mix_samples) / 22050.0
    emit_progress("beat", 20, "Mendeteksi tempo & ketukan...")
    _, _, flux = compute_stft_features(mix_samples, sr=22050)
    bpm = estimate_bpm(flux, sr=22050)
    phase_sec = estimate_beat_phase(flux, bpm, sr=22050)

    harmonic_samples = None
    demucs_used = False
    if use_demucs:
        cache_dir = Path(audio_path).parent / "stems"
        harmonic_samples = separate_harmonic_stem(audio_path, cache_dir=cache_dir, target_sr=22050)
        if harmonic_samples is not None and len(harmonic_samples) > 0:
            demucs_used = True

    analysis_samples = harmonic_samples if demucs_used else mix_samples
    emit_progress("features", 70, "Menganalisis chroma & nada dasar...")
    chroma, bass_chroma, _ = compute_stft_features(analysis_samples, sr=22050)
    _, key_mode, key_label = detect_key(np.sum(chroma, axis=0))
    key_root = NOTE_NAMES.index(key_label.rstrip("m"))

    timeline = None
    engine_name = "dsp-fallback"

    # Urutan engine: BTC Transformer -> CREMA ONNX -> DSP Chroma
    if preferred_engine in ("auto", "btc-transformer"):
        emit_progress("btc", 80, "Menjalankan deteksi chord BTC Transformer...")
        btc_timeline = run_btc_transformer(
            analysis_samples, bpm, phase_sec=phase_sec, large_voca=btc_large_voca
        )
        if btc_timeline is not None and len(btc_timeline) > 0:
            timeline = btc_timeline
            engine_name = "btc-transformer" if btc_large_voca else "btc-transformer-25"

    if timeline is None and preferred_engine in ("auto", "btc-transformer", "crema-onnx"):
        emit_progress("onnx", 85, "Mencoba deteksi chord CREMA ONNX...")
        crema_timeline = run_crema_onnx(
            audio_path,
            bpm,
            phase_sec=phase_sec,
            harmonic_22k=harmonic_samples if demucs_used else None,
            auto_download=False,
        )
        if crema_timeline is not None and len(crema_timeline) > 0:
            timeline = crema_timeline
            engine_name = "crema-onnx"

    if timeline is not None and len(timeline) > 0:
        engine = f"demucs+{engine_name}" if demucs_used else engine_name
        key_root, key_mode, key_label = refine_key_from_timeline(
            np.sum(chroma, axis=0), timeline
        )
    else:
        engine = "demucs+dsp-fallback" if demucs_used else "dsp-fallback"
        if preferred_engine != "dsp-fallback":
            emit_progress(
                "fallback",
                90,
                "Model AI chord belum diunduh — menggunakan Mode Cepat Offline (DSP Chroma). Unduh model di Pengaturan.",
            )
        timeline = run_dsp_fallback(
            chroma, bass_chroma, duration_sec, bpm, phase_sec, key_root, key_mode
        )

    emit_progress("done", 100, "Selesai.")
    return {
        "engine": engine,
        "demucsUsed": demucs_used,
        "durationSec": round(duration_sec, 2),
        "bpm": bpm,
        "key": key_label,
        "timeSig": "4/4",
        "timeline": timeline,
    }


def main():
    if len(sys.argv) < 2:
        print(
            json.dumps(
                {
                    "error": "Usage: analyze_audio.py <audio_path> [--demucs|--no-demucs] [--engine auto|btc-transformer|crema-onnx|dsp-fallback]"
                }
            )
        )
        sys.exit(1)
    audio_path = str(Path(sys.argv[1]))
    use_demucs = "--demucs" in sys.argv[2:]
    preferred_engine = "btc-transformer"
    btc_large_voca = True
    args = sys.argv[2:]
    for i, a in enumerate(args):
        if a == "--engine" and i + 1 < len(args):
            preferred_engine = args[i + 1]
        elif a == "--btc-voca" and i + 1 < len(args):
            btc_large_voca = args[i + 1] != "small"
    try:
        result = analyze(
            audio_path,
            use_demucs=use_demucs,
            preferred_engine=preferred_engine,
            btc_large_voca=btc_large_voca,
        )
        print(json.dumps(result))
    except Exception as exc:
        print(json.dumps({"error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
