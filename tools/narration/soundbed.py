#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "soundfile"]
# ///
"""Synthesize a quiet music bed and short sound effects for narrated films.

The pad has no loop. It changes chord where the narration starts a new beat, takes each chord
from a palette by a seeded random walk, and changes its texture at each scene. `mix.py` gives
the seed and the levels of the film. Everything is synthesized here: no sample is read.

The other effects are in `foley.py`. Run this script with `list` to see them all, `render NAME --out PATH.wav` to
audition one, or `sheet` for a page with every one of them.
"""
import argparse
import io
import json
import os
import tempfile
import sys
import struct
from contextlib import contextmanager
from math import gcd
from numbers import Integral
from pathlib import Path

import numpy as np
from scipy.ndimage import uniform_filter1d
from scipy.signal import butter, resample_poly, sosfilt

if __name__ == "__main__":
    # The standalone command can run directly from an installed package.
    sys.dont_write_bytecode = True

if __package__:
    from .checks import SHAPE_KEYS, SOUND_EFFECTS
else:
    from checks import SHAPE_KEYS, SOUND_EFFECTS

STEP = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}


def hz(note):
    """The frequency of a note such as A2, in equal temperament with A4 at 440 Hz."""
    return 440.0 * 2 ** ((STEP[note[0]] + 12 * (int(note[1:]) + 1) - 69) / 12)


# Chords of C major, bass first. The notes are sines, and two sines closer than a minor third
# sound rough, so each voicing keeps its notes at least that far apart.
PALETTE = {
    "Am": "A2 E3 A3 C4 E4",
    "Am7": "A2 E3 G3 C4 E4",
    "F": "F2 C3 F3 A3 C4",
    "Fmaj7": "F2 C3 A3 C4 E4",
    "C": "C3 G3 C4 E4 G4",
    "Cmaj7": "C3 G3 B3 E4 G4",
    "G": "G2 D3 G3 B3 D4",
    "Em": "E3 B3 E4 G4 B4",
    "Dm": "D3 A3 D4 F4 A4",
}
# How loud each of the five voices is, bass first. Each scene takes one texture.
TEXTURES = {
    "full": [1.0, 0.74, 0.59, 0.49, 0.42],
    "high": [0.35, 0.5, 0.7, 0.65, 0.6],
    "low": [1.0, 0.8, 0.5, 0.25, 0.12],
    "open": [0.8, 0.3, 0.7, 0.2, 0.6],
}
DRIFT = [47.0, 61.0, 37.0, 53.0, 29.0]  # Seconds. Each voice swells and fades at its own period, so the blend does not repeat.
CROSS, SHORTEST, LONGEST = 5.0, 8.0, 20.0  # Seconds: the crossfade between two chords, and the limits of how long one chord lasts.


def plan(total, beats, scenes, seed):
    """Choose when the chord changes and which chord and texture each part gets.
    `beats` and `scenes` are start times in seconds. Returns a list of (start, end, chord, texture)."""
    rng = np.random.default_rng(seed)
    # A chord changes just before a beat starts, in the pause between two sentences.
    cuts = [0.0]
    for at in sorted(beats):
        if at - 0.3 - cuts[-1] >= SHORTEST and total - at >= SHORTEST: cuts.append(at - 0.3)
    cuts.append(total)
    # A long beat gets more than one chord.
    edges = [0.0]
    for a, b in zip(cuts, cuts[1:]):
        parts = int(np.ceil((b - a) / LONGEST))
        edges += [a + (b - a) * (i + 1) / parts for i in range(parts)]
    names = list(PALETTE)
    tones = {n: {note[0] for note in PALETTE[n].split()} for n in names}
    textures, chords, out = list(TEXTURES), [], []
    scene_texture = []
    for _ in scenes:
        scene_texture.append(rng.choice([x for x in textures if not scene_texture or x != scene_texture[-1]]))
    for a, b in zip(edges, edges[1:]):
        # The next chord is not one of the last two. A chord that shares more notes with the last one is more likely.
        # It shares at least one note with the last chord, so that the crossfade has a note that stays.
        options = [n for n in names if n not in chords[-2:] and (not chords or tones[n] & tones[chords[-1]])]
        weights = np.array([(len(tones[n] & tones[chords[-1]]) + 0.5) ** 1.5 if chords else 1.0 for n in options])
        chords.append(str(rng.choice(options, p=weights / weights.sum())))
        scene = max([i for i, s in enumerate(scenes) if s <= a + 1.0], default=0)
        out.append((a, b, chords[-1], str(scene_texture[scene])))
    return out


def pad(total, rate, parts):
    """Draw the pad for the plan from `plan`. Returns stereo samples with an RMS of 1."""
    n = int(total * rate)
    out = np.zeros((n, 2), dtype=np.float32)
    for k, (start, end, chord, texture) in enumerate(parts):
        a, b = max(0, int((start - CROSS / 2) * rate)), min(n, int((end + CROSS / 2) * rate))
        _paint_chord(out[a:b], a, b, rate, start, end, chord, TEXTURES[texture], k == 0, k == len(parts) - 1)
    out = sosfilt(butter(2, 900, "low", fs=rate, output="sos"), out, axis=0).astype(np.float32)
    return out / np.sqrt(np.mean(np.square(out, dtype=np.float64)))


def _paint_chord(out, a, b, rate, start, end, chord, gains, first, last):
    t = np.arange(a, b) / rate
    # The gains of two neighbors add up to 1 through the crossfade, so a note that both chords have stays level.
    rise = np.ones_like(t) if first else np.sin(np.clip((t - (start - CROSS / 2)) / CROSS, 0, 1) * np.pi / 2) ** 2
    fall = np.ones_like(t) if last else np.sin(np.clip(((end + CROSS / 2) - t) / CROSS, 0, 1) * np.pi / 2) ** 2
    for j, note in enumerate(PALETTE[chord].split()):
        f = hz(note)
        gain = gains[j] * (1 + 0.3 * np.sin(2 * np.pi * t / DRIFT[j] + j)) * rise * fall
        # The phase is linear in time, so the pitch is constant. The two channels differ by 0.3 percent, which moves the
        # sound slowly between left and right. The phase depends on the note only, so a note that two chords share lines up.
        out[:, 0] += (gain * np.sin(2 * np.pi * f * 0.9985 * t + f)).astype(np.float32)
        out[:, 1] += (gain * np.sin(2 * np.pi * f * 1.0015 * t + f + 0.6)).astype(np.float32)


def level(voice, rate, under=-22.0, pause=-15.0):
    """The gain of the pad over time, as a fraction of the level of the voice, and where the voice speaks.
    `under` and `pause` are in decibels below the voice: under speech, and in a long pause.
    A pause of 1 second or less does not raise the pad. A pause of 2.2 seconds raises it in full."""
    # Work on frames of 20 ms, then stretch the result back to samples.
    hop = rate // 50
    frames = len(voice) // hop
    energy = np.sqrt(np.mean(voice[: frames * hop].reshape(frames, hop).astype(np.float64) ** 2, axis=1))
    gains, speaking = _level_frames(energy, under, pause)
    at = (np.arange(len(voice), dtype=np.float32) / hop)
    gain = np.interp(at, np.arange(frames) + 0.5, gains).astype(np.float32)
    return gain, np.interp(at, np.arange(frames) + 0.5, speaking.astype(np.float64)) > 0.5


def _level_frames(energy, under, pause):
    silent = (energy <= 0.012).astype(np.float64)
    speaking = np.clip(uniform_filter1d(1 - silent, 25, mode="nearest") * 2.2, 0, 1) > 0.5
    lift = np.clip((uniform_filter1d(silent, 120, mode="nearest") - 0.42) / 0.5, 0, 1)
    lift = uniform_filter1d(lift, 25, mode="nearest")
    low, high = 10 ** (under / 20), 10 ** (pause / 20)
    return low + (high - low) * lift, speaking


def decibels(x):
    return 20 * np.log10(np.sqrt(np.mean(np.square(x, dtype=np.float64))) + 1e-12)


SOUND_EFFECT_RATE = 48_000
SOUND_EFFECT_MIN_RATE = 8_000
BELL_NOTES = (659.25, 987.77, 1318.51)


def bell_samples(t, notes, gain):
    """Return the legacy bell as mono float32 samples, preserving its per-note summation order."""
    out = np.zeros(len(t), dtype=np.float32)
    for index, pitch in enumerate(notes):
        decay = np.exp(-t / (1.5 - index * 0.3)) * np.clip((t - index * 0.09) / 0.006, 0, 1)
        out += (gain / (1 + index * 0.6) * decay * (np.sin(2 * np.pi * pitch * t) + 0.25 * np.sin(2 * np.pi * 2.01 * pitch * t))).astype(np.float32)
    return out


def _bell(t):
    """Use the classic Vizmatic bell with a gentle fade at the end of its five-second tail."""
    return bell_samples(t, BELL_NOTES, 1.0) * np.clip((t[-1] - t) / 0.25, 0, 1)


def _tap(t):
    """Combine damped wood resonances with a brief, filtered impact."""
    out = np.zeros_like(t)
    for frequency, gain, decay in ((620, 1.0, 0.026), (1090, 0.55, 0.015), (1870, 0.28, 0.009)):
        out += gain * np.sin(2 * np.pi * frequency * t) * np.exp(-t / decay)
    noise = np.random.default_rng(4101).standard_normal(len(t))
    impact = sosfilt(butter(2, 3800, "lowpass", fs=SOUND_EFFECT_RATE, output="sos"), noise)
    return out + 0.3 * impact * np.exp(-t / 0.0025)


def _slide(t):
    """Move from a dark brush texture to a bright one through a smooth swell."""
    noise = np.random.default_rng(4102).standard_normal(len(t))
    dark = sosfilt(butter(2, (650, 2100), "bandpass", fs=SOUND_EFFECT_RATE, output="sos"), noise)
    bright = sosfilt(butter(2, (2500, 6500), "bandpass", fs=SOUND_EFFECT_RATE, output="sos"), noise)
    motion = t / t[-1]
    envelope = np.sin(np.pi * motion) ** 2
    texture = 0.85 + 0.15 * np.sin(2 * np.pi * (23 * t + 24 * t * t))
    return ((1 - motion) * dark + motion * bright) * envelope * texture


def _latch(t):
    """Make a light metal contact followed by a lower, firmer catch."""
    out = np.zeros_like(t)
    noise = np.random.default_rng(4103).standard_normal(len(t))
    click = sosfilt(butter(2, (1400, 7000), "bandpass", fs=SOUND_EFFECT_RATE, output="sos"), noise)
    for start, gain, pitch in ((0.0, 0.65, 2400), (0.085, 1.0, 1700)):
        local = np.maximum(t - start, 0)
        attack = 1 - np.exp(-local / 0.0006)
        ring = np.sin(2 * np.pi * pitch * local) + 0.45 * np.sin(2 * np.pi * pitch * 1.71 * local)
        body = 0.65 * np.sin(2 * np.pi * 230 * local) * np.exp(-local / 0.022)
        out += gain * attack * (ring * np.exp(-local / 0.009) + body + click * np.exp(-local / 0.002))
    return out


def _resolve(t):
    """Play a rounded G4 followed by C5, with a short overlapping tail."""
    out = np.zeros_like(t)
    for start, note, gain, decay in ((0.0, "G4", 0.78, 0.105), (0.22, "C5", 1.0, 0.12)):
        local = np.maximum(t - start, 0)
        envelope = (1 - np.exp(-local / 0.008)) ** 2 * np.exp(-local / decay)
        phase = 2 * np.pi * hz(note) * local
        out += gain * envelope * (np.sin(phase) + 0.22 * np.sin(2 * phase) + 0.06 * np.sin(3 * phase))
    return out


# Shared metadata lives in the dependency-free catalog in checks.py.
# This dispatch derives its keys from the synthesis functions instead of repeating the catalog names.
_EFFECTS = {
    synthesize.__name__.removeprefix("_"): synthesize
    for synthesize in (_tap, _slide, _latch, _resolve, _bell)
}


def sound_effect(name: str, rate: int = SOUND_EFFECT_RATE) -> np.ndarray:
    """Return deterministic mono float32 samples with an absolute peak of 1.

    Effects are synthesized at 48 kHz and resampled when `rate` differs. Apply a low gain before mixing with speech.
    The returned array is new on each call. The rate must be an integer of at least 8 kHz.
    Invalid names and sample rates raise ValueError.
    """
    if not isinstance(name, str) or name not in _EFFECTS:
        raise ValueError(f"Unknown sound effect {name!r}. Choose from: {', '.join(_EFFECTS)}.")
    if isinstance(rate, bool) or not isinstance(rate, Integral) or rate < SOUND_EFFECT_MIN_RATE:
        raise ValueError("Sample rate must be an integer of at least 8000 Hz.")
    rate = int(rate)
    effect = SOUND_EFFECTS[name]
    length = round(effect["seconds"] * rate)
    if length < 3:
        raise ValueError("Sample rate is too low for this sound effect.")
    t = np.arange(round(effect["seconds"] * SOUND_EFFECT_RATE)) / SOUND_EFFECT_RATE
    samples = _EFFECTS[name](t)
    # Taper before resampling to keep the boundary from exciting the resampling filter.
    _fade_effect(samples, SOUND_EFFECT_RATE)
    if rate != SOUND_EFFECT_RATE:
        divisor = gcd(rate, SOUND_EFFECT_RATE)
        samples = resample_poly(samples, rate // divisor, SOUND_EFFECT_RATE // divisor)[:length]
        _fade_effect(samples, rate)
    samples = samples.astype(np.float32)
    peak = np.max(np.abs(samples))
    if not np.isfinite(peak) or peak == 0:
        raise ValueError(f"Cannot synthesize {name!r} at {rate} Hz.")
    return samples / peak


def _fade_effect(samples, rate):
    """Taper both ends to exact silence without masking a short impact."""
    limit = max(2, len(samples) // 2)
    attack = min(max(2, round(0.0008 * rate)), limit)
    release = min(max(2, round(0.012 * rate)), limit)
    samples[:attack] *= np.sin(np.linspace(0, np.pi / 2, attack)) ** 2
    samples[-release:] *= np.sin(np.linspace(np.pi / 2, 0, release)) ** 2


BED_TEXTURES = {"warm": "full", "open": "open", "low": "low"}


@contextmanager
def _bed_writer(output, rate, frames):
    import soundfile as sf

    if str(output) == "-":
        frame_bytes = 2 * 3
        data_bytes = frames * frame_bytes
        if data_bytes > 0xffffffff - 36:
            raise ValueError("The stereo PCM24 bed exceeds the WAV stream size limit.")
        # The voice scan supplies both RIFF lengths before synthesis starts.
        header = struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + data_bytes, b"WAVE", b"fmt ", 16,
                             1, 2, rate, rate * frame_bytes, frame_bytes, 24, b"data", data_bytes)
        stream = sys.stdout.buffer
        stream.write(header)
        # Pack one synthesis block with the same converter used for the WAV file.
        # A separate buffer also supports stdout redirected to a seekable file.
        def write(samples):
            block = io.BytesIO()
            with sf.SoundFile(block, "w", rate, 2, format="RAW", subtype="PCM_24", endian="LITTLE") as target:
                target.write(samples)
            stream.write(block.getbuffer())

        yield write
        stream.flush()
    else:
        with tempfile.TemporaryDirectory(dir=Path(output).parent) as directory:
            temporary = Path(directory) / "bed.wav"
            with sf.SoundFile(temporary, "w", rate, 2, subtype="PCM_24", format="WAV") as target:
                yield target.write
            os.replace(temporary, output)


def render_bed(voice_path, output, seed=0, palette="warm", beats=(), scenes=(), *, start_sample=0, end_sample=None):
    """Write the requested samples of the bed, using the whole recording for levels and timing."""
    import soundfile as sf

    from_stdin = str(voice_path) == "-"
    if str(output) != "-" and not from_stdin and Path(voice_path).resolve() == Path(output).resolve():
        raise ValueError("The bed and voice must have different paths.")
    with sf.SoundFile(sys.stdin.fileno() if from_stdin else voice_path, closefd=not from_stdin) as voice:
        rate = voice.samplerate
        if rate < 8000 or voice.channels not in (1, 2):
            raise ValueError("Use a nonempty mono or stereo recording at 8000 Hz or higher.")
        hop = rate // 50
        energies, n = [], 0
        while len(block := voice.read(hop * 128, dtype="float32", always_2d=True)):
            n += len(block)
            power = np.mean(np.square(block, dtype=np.float64), axis=1)
            if not np.isfinite(power).all():
                raise ValueError("Voice samples must be finite.")
            starts = np.arange(0, len(power), hop)
            energies.append(np.sqrt(np.add.reduceat(power, starts) / np.minimum(hop, len(power) - starts)))
    if not n:
        raise ValueError("The voice recording is empty.")
    stop = n if end_sample is None else end_sample
    if type(start_sample) is not int or type(stop) is not int or not 0 <= start_sample < stop <= n:
        raise ValueError(f"The sample range must satisfy 0 <= start < end <= {n}.")
    total = n / rate
    for marks in (beats, scenes):
        if not isinstance(marks, (list, tuple)) or not all(type(m) in (int, float) and 0 <= m <= total for m in marks):
            raise ValueError("Beat and scene times must be numbers within the recording.")
    parts = plan(total, beats, sorted({0.0, *scenes}), seed)
    energy = np.concatenate(energies)
    gains, speaking = _level_frames(energy, -23, -17)
    reference = np.sqrt(np.mean(energy[speaking] ** 2)) if np.any(speaking) else 0.0
    centers = np.arange(len(energy)) + 0.5
    texture = np.array(TEXTURES[BED_TEXTURES[palette]])
    filt = butter(2, 900, "low", fs=rate, output="sos")
    state = np.zeros((len(filt), 2, 2))
    current = 0
    with _bed_writer(output, rate, stop - start_sample) as write:
        # Prime the 900 Hz filter with one second of the actual preceding chords.
        for a in range(max(0, start_sample - rate), stop, rate):
            b = min(a + rate, stop)
            samples = np.zeros((b - a, 2), dtype=np.float32)
            while current + 1 < len(parts) and int((parts[current][1] + CROSS / 2) * rate) <= a:
                current += 1
            for k in range(current, len(parts)):
                start, end, chord, name = parts[k]
                lo, hi = max(a, int((start - CROSS / 2) * rate)), min(b, int((end + CROSS / 2) * rate))
                if lo >= b:
                    break
                weights = texture * np.array(TEXTURES[name])
                weights /= np.sqrt(0.5 * np.sum(weights ** 2))
                _paint_chord(samples[lo-a:hi-a], lo, hi, rate, start, end, chord, weights, k == 0, k == len(parts) - 1)
            samples, state = sosfilt(filt, samples, axis=0, zi=state)
            if b <= start_sample:
                continue
            if a < start_sample:
                samples = samples[start_sample - a:]
                a = start_sample
            at = np.arange(a, b)
            envelope = np.minimum(1, np.minimum(at / (1.5 * rate), (n - 1 - at) / (2 * rate)))
            gain = np.interp(at / hop, centers, gains) * reference * envelope
            write(samples * gain[:, None])


def main():
    parser = argparse.ArgumentParser(description="List or render original sound effects for narrated films.")
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="List the available effects and their descriptions.")
    render = commands.add_parser("render", help="Render an effect as a 48 kHz PCM WAV file. The first five are quiet and mono. The others are stereo.")
    render.add_argument("name", choices=SOUND_EFFECTS, metavar="name", help="A name of the list.")
    render.add_argument("--out", type=Path, required=True, help="The output WAV path.")
    render.add_argument("--seconds", type=float, help="The length of a sound that has no length of its own.")
    for name, (low, high) in SHAPE_KEYS.items():
        render.add_argument(f"--{name}", type=float, help=f"From {low:g} to {high:g}." + (" In half steps." if name == "pitch" else " 1 is as it is."))
    render.add_argument("--material", help="What it is made of, for a sound that has materials.")
    render.add_argument("--seed", type=int, help="Another number is another take.")
    sheet = commands.add_parser("sheet", help="Write one WAV with every effect, a spectrogram for each, and a page to listen to them.")
    sheet.add_argument("--out", type=Path, default=Path("sounds-sheet"), help="The output folder. Defaults to sounds-sheet.")
    bed = commands.add_parser("bed", help="Write a stereo ambient bed under an existing narration.")
    bed.add_argument("--voice", type=Path, required=True, help="Voice recording, or - for a WAV stream on stdin.")
    bed.add_argument("--out", type=Path, required=True, help="Output WAV path, or - for a stereo PCM24 WAV stream on stdout.")
    bed.add_argument("--seed", type=int, default=0)
    bed.add_argument("--palette", choices=BED_TEXTURES, default="warm")
    bed.add_argument("--timing", type=Path, help="JSON with optional beats and scenes arrays, in seconds.")
    bed.add_argument("--start-sample", type=int, default=0, help="First sample per channel to write, counted from zero.")
    bed.add_argument("--end-sample", type=int, help="Stop before this sample per channel. Defaults to the end of the recording.")
    args = parser.parse_args()
    if args.command == "list":
        for name, about in SOUND_EFFECTS.items():
            print(f"{name}: {about['description']}" + (f" Made of {', '.join(about['materials'])}." if "materials" in about else ""))
        return
    import soundfile as sf

    try:
        if args.command == "bed":
            marks = json.loads(args.timing.read_text()) if args.timing else {}
            if not isinstance(marks, dict) or marks.keys() - {"beats", "scenes"}:
                raise ValueError("Timing must be an object with optional beats and scenes arrays.")
            render_bed(args.voice, args.out, args.seed, args.palette, marks.get("beats", ()), marks.get("scenes", ()),
                       start_sample=args.start_sample, end_sample=args.end_sample)
            return
        if args.command == "sheet":
            import soundsheet

            count, seconds = soundsheet.write(args.out)
            print(f"Wrote {count} sounds to {args.out}: sounds.wav ({seconds:.0f} s), a picture for each, and index.html, which plays them.")
            return
        if not args.out.resolve().parent.is_dir():
            raise ValueError(f"{args.out.parent} is not a folder. Make it first, or give another path.")
        shape = {key: getattr(args, key) for key in ("seconds", "material", "seed", *SHAPE_KEYS) if getattr(args, key) is not None}
        if shape.get("seed", 0) < 0:
            raise ValueError("--seed is a whole number, 0 or more.")
        if "kind" not in SOUND_EFFECTS[args.name]:
            if shape:
                raise ValueError(f"{args.name} does not have {', '.join(f'--{key}' for key in shape)}.")
            sf.write(args.out, sound_effect(args.name) * 0.16, SOUND_EFFECT_RATE, subtype="PCM_16", format="WAV")
        else:
            import foley

            sf.write(args.out, foley.clip(args.name, **shape), SOUND_EFFECT_RATE, subtype="PCM_24", format="WAV")
    except (OSError, RuntimeError, ValueError) as error:
        parser.exit(1, f"error: {error}\n")
    print(f"Rendered {args.name} to {args.out}.")


if __name__ == "__main__":
    main()
