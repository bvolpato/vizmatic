#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "soundfile"]
# ///
"""How loud the film is, and how far the music is under the voice in each scene, as a broadcast meter hears it.

The mix step prints this too. This step measures the mix that is there, and mixes nothing: narration.wav, with the voice, the
music and the effects alone that the mix step wrote under stills/. With --movie it measures the sound of the rendered movie,
with its true peak after the codec.

A scene is measured over the words that the voice says: the voice, and the music over the same samples, each with the two
gates of the meter, so a rest of the music does not count as quiet music. The target is mix.target of film.json. The step
fails when the film is outside it, and says by how much to change which option.

Usage: loudness.py <folder> [movie.mp4] [--movie | --draft] [--json]"""
import json
import subprocess

import numpy as np

import checks
import film
import meter

NEAR = 0.05       # A figure that is nearer to a limit than this is on it: the report shows one decimal.
OFF = 0.5         # The loudness of a film is right when it is this near to its target.
NO_MUSIC = 30.0   # Music that is farther under the voice than this is the end of a reverb, or nothing.
OPENS = 0.35      # A picture opens this long before the first word of its scene.


def said(beat, samples):
    """The samples of the words of one beat. A beat whose words have no times is measured over its take."""
    spans = [(word["start"], word["end"]) for word in beat.take["words"] if word["end"] > word["start"]] or [(0.0, beat.take["duration"])]
    where = np.zeros(int((beat.voice_end - beat.start) * meter.RATE) + 2, dtype=bool)
    for start, end in spans:
        where[int(start * meter.RATE):int(end * meter.RATE)] = True
    found = np.flatnonzero(where) + int(beat.start * meter.RATE)
    return found[found < samples]


def under(voice, music, where):
    """How far the music is under the voice over some samples, in LU, or None where one of them does not sound."""
    ours, theirs = meter.integrated(voice[where]), meter.integrated(music[where])
    if ours <= meter.SILENT or theirs <= meter.SILENT or ours - theirs > NO_MUSIC:
        return None
    return ours - theirs


def measure(line, voice, music, effects, sound, peak, target, name="narration.wav"):
    """The loudness of a film and of each of its scenes, with the scene that is the farthest outside the target first.
    The tracks are powers of meter.py, over the same samples. `voice`, `music` and `effects` are as they go into the mix.
    `sound` is what came out of it, so a scene also says how loud its parts are in the film."""
    samples = min(len(voice), len(music), len(sound))
    ids, rows, spoken = list(line.scenes), [], []
    for at, scene in enumerate(ids):
        beats = [(beat, said(beat, samples)) for beat in line.beats if beat.scene == scene]
        where = np.concatenate([part for _, part in beats])
        spoken.append(where)
        # The loudness pass can give each scene a gain of its own.
        parts = voice[where] + music[where] + (effects[where] if effects is not None else 0)
        gain = meter.integrated(sound[where]) - meter.integrated(parts)
        level, gaps = under(voice, music, where), [(gap, beat) for beat, part in beats if (gap := under(voice, music, part)) is not None]
        nearest = min(gaps, key=lambda pair: pair[0], default=None)
        start, end = (0.0 if at == 0 else line.scenes[scene] - OPENS), (line.total if at + 1 == len(ids) else line.scenes[ids[at + 1]] - OPENS)
        heard = loudest_effect(voice, music, effects, sound, start, end) if effects is not None else None
        ours = meter.integrated(voice[where])
        rows.append({
            "scene": scene, "start": line.scenes[scene], "voice": ours + gain, "music": None if level is None else ours - level + gain, "under": level,
            "change": change(level, target["under"]),
            "nearest": None if nearest is None else {"beat": nearest[1].index, "under": nearest[0]}, "effects": heard,
        })
    low, high = target["under"]
    outside = lambda row: (1.0, 0.0) if row["under"] is None else (0.0, -max(low - row["under"], -np.inf if high is None else row["under"] - high))
    return {
        "sound": name, "target": target,
        "loudness": meter.integrated(sound), "peak": peak, "under": under(voice, music, np.concatenate(spoken)),
        "scenes": sorted(rows, key=outside),
    }


def loudest_effect(voice, music, effects, sound, start, end):
    """Where the effects of a scene are the loudest, and how loud they are there in the film, or None. A blow is where the
    limiter of the mix works, so it counts with the gain that it has at that moment."""
    first = int(start * meter.RATE)
    part = effects[first:int(end * meter.RATE)]
    if len(part) < meter.BLOCK:
        return None
    loud, when = meter.loudest(part)
    if loud < meter.SILENT + 10:
        return None
    at = first + int(when * meter.RATE) - meter.BLOCK // 2
    block = slice(at, at + meter.BLOCK)
    parts = voice[block].mean(dtype=np.float64) + music[block].mean(dtype=np.float64) + effects[block].mean(dtype=np.float64)
    return {"loudness": float(loud + meter.lufs(sound[block].mean(dtype=np.float64)) - meter.lufs(parts)), "at": start + when}


def change(level, limits):
    """By how many LU the music of a scene must change to be inside the target: less than 0 is quieter, and 0 is inside."""
    low, high = limits
    if level is None or low - NEAR <= level and (high is None or level <= high + NEAR):
        return 0.0
    return level - low if level < low else level - high


def table(report):
    """The report as lines: the film, and then each scene."""
    low, high = report["target"]["under"]
    lines = [f"{report['sound']}: {report['loudness']:.1f} LUFS (target {report['target']['loudness']:g}), true peak {report['peak']:.1f} dBFS (target {report['target']['peak']:g} or less)"]
    if not report["scenes"]:
        return lines
    width = max(5, *(len(row["scene"]) for row in report["scenes"]))
    beats = [f"{row['scene']}/{row['nearest']['beat']}" if row["nearest"] else "" for row in report["scenes"]]
    wide = max(12, *(len(beat) + 6 for beat in beats))
    lines.append(f"over the words of each scene: the voice and the music in LUFS, and how far the music is under the voice in LU (target {low:g} {'or more' if high is None else f'to {high:g}'})")
    lines.append(f"{'scene':{width}}  voice  music  under  {'nearest beat':{wide}}  loudest effect")
    for row, beat in zip(report["scenes"], beats):
        music = f"{row['music']:6.1f} {row['under']:6.1f}" if row["under"] is not None else f"{'none':>6} {'':6}"
        nearest = f"{beat:{wide - 6}} {row['nearest']['under']:5.1f}" if row["nearest"] else ""
        effect = f"{row['effects']['loudness']:6.1f} at {row['effects']['at']:.1f}s" if row["effects"] else ""
        wrong = "" if not row["change"] else f"{abs(row['change']):.1f} LU too {'near' if row['change'] < 0 else 'far'}"
        lines.append(f"{row['scene']:{width}} {row['voice']:6.1f} {music}  {nearest:{wide}}  {effect:17}  {wrong}".rstrip())
    return lines


def outward(value):
    """A change with one decimal that is not smaller than it must be."""
    return float(np.sign(value) * np.ceil(abs(value) * 10 - 1e-6) / 10)


def one_change(report):
    """The smallest change of the music of all scenes that brings each scene inside the target, or None: one is too near when another is too far."""
    low, high = report["target"]["under"]
    levels = [row["under"] for row in report["scenes"] if row["under"] is not None]
    least, most = -np.inf if high is None else max(levels) - high, min(levels) - low
    move = outward(most if most < 0 else least if least > 0 else 0.0)
    return move if least - NEAR <= move <= most + NEAR else None


def advice(found, report, level=None):
    """What to change, one sentence for each thing that is outside the target, with the option and by how much. `level` is
    the level that the mix gave the music, for a film that does not say it."""
    music, said = found.mix["music"], []
    wrong = sorted((row for row in report["scenes"] if row["change"]), key=lambda row: row["change"])
    scored = [row for row in report["scenes"] if row["under"] is not None]
    low, high = report["target"]["under"]
    bed, option = ("pad", "mix.levels.under") if music is None else ("music", "mix.music.level")
    now = found.mix["levels"]["under"] if music is None else level if level is not None else music["level"]
    if wrong:
        each = ", ".join(f"{row['scene']} {abs(row['change']):.1f} LU too {'near' if row['change'] < 0 else 'far'}" for row in wrong)
        limits = f"{low:g} LU or more" if high is None else f"{low:g} to {high:g} LU"
        said.append(f"The {bed} must be {limits} under the voice, and {len(wrong)} of {len(scored)} scenes are outside: {each}.")
        sections = "in score.json, change the \"level\" of the sections: " + ", ".join(f"{row['scene']} {row['change']:+.1f}" for row in wrong)
        move = one_change(report)
        if music is not None and music["level"] == "auto":
            said.append(f"The level is auto, and it moves a scene by some decibels only. {'I' + sections[1:] if found.plan is not None else 'Change the score there'}.")
        elif move is not None and checks.number(now) and now + move <= 0:
            said.append(f"{'Lower' if move < 0 else 'Raise'} {option} by {abs(move):.1f}, to {now + move:.1f}: then each scene is inside.")
        elif move is not None and music is not None:
            said.append(f"Raise {option} to 0, and lower mix.music.duck or mix.music.carve, until the music is {move:.1f} LU louder.")
        elif music is not None:
            said.append(f'No one level brings all of them inside. Give "level": "auto" in mix.music' + (f", or {sections}." if found.plan is not None else ", or change the score there."))
        else:
            said.append("Change mix.levels.under, or the swells of mix.swells.")
    covered = [f"{row['scene']}/{row['nearest']['beat']} by {-row['nearest']['under']:.1f} LU" for row in report["scenes"] if row["nearest"] and row["nearest"]["under"] < -NEAR]
    if covered:
        said.append(f"The {bed} is louder than the voice in {', '.join(covered)}. Lower it there, or raise mix.music.duck." if music is not None else f"The {bed} is louder than the voice in {', '.join(covered)}. Lower {option}, or move a swell away from the voice.")
    return said + master_advice(found, report)


def master_advice(found, report):
    """What to change for the loudness and the true peak of the whole film."""
    given, target, said = found.given.get("mix", {}), found.target, []
    off = report["loudness"] - target["loudness"]
    if report["loudness"] > meter.SILENT and abs(off) > OFF:
        asked = checks.LOUDNESS if found.mix["loudness"] is None else found.mix["loudness"]
        wrong = f"The film is at {report['loudness']:.1f} LUFS, {abs(off):.1f} LU {'under' if off < 0 else 'over'} the target of {target['loudness']:g}"
        if abs(asked - target["loudness"]) > 0.01:
            said.append(f"{wrong}. " + (f"Change mix.loudness from {asked:g} to {target['loudness']:g}." if found.mix["loudness"] is not None else f'Give "loudness": {target["loudness"]:g} in the mix of film.json, or {asked:g} to keep it.'))
        elif off < 0 and report["peak"] > target["peak"] - 0.6:
            loud = max((row["effects"] for row in report["scenes"] if row["effects"]), key=lambda heard: heard["loudness"], default=None)
            said.append(f"{wrong}: its peaks leave no room for more. " + (f"Lower the effect at {loud['at']:.1f} s" if loud else "Lower the peaks of the music") + ('.' if given.get("polish") else ', or add "polish": true, which takes the peaks of the voice.'))
        else:
            said.append(f"{wrong}. Change mix.loudness by {-off:+.1f}, to {asked - off:.1f}.")
    over = report["peak"] - target["peak"]
    if over > NEAR:
        wrong = f"The true peak is {report['peak']:.1f} dBFS, {over:.1f} dB over the target of {target['peak']:g}"
        if report["sound"] != "narration.wav":
            said.append(f"{wrong}, after the codec. Encode the sound again with less of it, with no new picture: {found.next('resound')}.")
        elif found.mix["peak"] is None:
            said.append(f'{wrong}. Give "target": {{ "peak": {target["peak"]:g} }} in the mix of film.json: then the limiter of the mix holds it.')
        else:
            said.append(f"{wrong}. Lower mix.loudness by {over + NEAR:.1f}.")
    return said


def rounded(report):
    """The report for JSON: two decimals are more than a meter knows."""
    if isinstance(report, dict):
        return {key: rounded(value) for key, value in report.items()}
    if isinstance(report, (list, tuple)):
        return [rounded(value) for value in report]
    if isinstance(report, (float, np.floating)):
        return round(float(report), 2) if np.isfinite(report) else None
    return report


def decoded(movie):
    """The sound of a movie as a player gets it."""
    raw = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-i", str(movie), "-map", "0:a:0", "-f", "f32le", "-ar", str(meter.RATE), "-ac", "2", "-"], check=True, stdout=subprocess.PIPE).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2)


def steps(sound):
    """The loudness of each tenth of a second."""
    count = len(sound) // meter.STEP
    return meter.lufs(sound[:count * meter.STEP].reshape(count, meter.STEP).mean(axis=1, dtype=np.float64))


def same_sound(one, other):
    """Do two powers have the same mix? One gain between them does not matter, and a codec changes a little."""
    a, b = steps(one), steps(other)
    count = min(len(a), len(b))
    heard = (a[:count] > -50) & (b[:count] > -50)
    if not heard.any():
        return False
    apart = (a[:count] - b[:count])[heard]
    return float(np.median(np.abs(apart - np.median(apart)))) < OFF


def stem(found, name, needed=True):
    """The power of one track that the mix step wrote alone."""
    import soundfile as sf

    path = found.root / "stills" / f"{name}-only.wav"
    if not path.exists():
        return film.fail(f"stills/{name}-only.wav is missing. Run the mix step first, which writes it: {found.next('mix')}") if needed else None
    samples, rate = sf.read(path, dtype="float32")
    if rate != meter.RATE:
        film.fail(f"stills/{name}-only.wav has a rate of {rate}, and the mix step writes {meter.RATE}. Mix again: {found.next('mix')}")
    return meter.power(samples)


def main(found, words, options):
    import soundfile as sf

    movie = found.movie(words, options) if words or "--movie" in options or "--draft" in options else None
    line, wav, notes = film.place(found.timing), found.root / "narration.wav", []
    if not wav.exists() and movie is None:
        film.fail(f"narration.wav is missing. Run the mix step first: {found.next('mix')}")
    mixed = sf.read(wav, dtype="float32", always_2d=True)[0] if wav.exists() else None
    heard = mixed if movie is None else decoded(movie)
    sound, name = meter.power(heard), "narration.wav" if movie is None else movie.name
    current, why = film.mix_state(found)
    if not current:
        notes.append(f"the sound that is there is not the mix of now: {why}")
    fits = True
    if movie is not None:
        if abs(len(heard) / meter.RATE - line.total) > film.SAME_LENGTH:
            fits = False
            notes.append(f"{name} is {len(heard) / meter.RATE:.2f} s long and the film is {line.total:.2f} s, so its scenes are not measured")
        elif mixed is None or not same_sound(sound, meter.power(mixed)):
            fits = False
            notes.append(f"{name} does not have the sound of narration.wav, so its scenes are not measured. To put it in: {found.next('resound')}")
    peak = meter.true_peak(heard)
    if fits:
        effects = stem(found, "effects", needed=False)
        report = measure(line, stem(found, "voice"), stem(found, "bed"), effects, sound, peak, found.target, name)
    else:
        report = {"sound": name, "target": found.target, "loudness": meter.integrated(sound), "peak": peak, "under": None, "scenes": []}
    warnings = advice(found, report)
    if "--json" in options:
        print(json.dumps(rounded({**report, "advice": warnings, "notes": notes})))
    else:
        for row in [*table(report), *(f"note: {note}" for note in notes)]:
            print(row)
    if warnings:
        film.verdict(" ".join(warnings), passed=False)
    film.verdict(f"{name} is inside the target{f', and so is each of its {len(report["scenes"])} scenes' if report['scenes'] else ''}.")


if __name__ == "__main__":
    film.run(main, "loudness", "loudness.py <folder> [movie.mp4] [--movie | --draft] [--json]", flags=("--movie", "--draft", "--json"), words=True)
