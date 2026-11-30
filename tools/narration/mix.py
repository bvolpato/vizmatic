#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy", "soundfile"]
# ///
"""Lay the voice on the timeline of the film, and add a quiet pad and selected sound effects.

The voice stays on top: the pad from soundbed.py stays well under it, and rises only in a long pause
and where the film asks for a swell. A film can bring its own score in place of the pad. The score keeps
its level, and studio.py makes room for the voice in the band of the voice. The film gives its seed, its
levels, its swells, its effects and its music in film.json, under "mix". The README of this folder describes
each key.

It writes narration.wav for the render. An agent cannot hear the result, so it prints how loud the film and
each of its scenes is, as loudness.py measures it, and writes the voice alone, the music alone, the effects
alone, and the mix before the loudness pass under stills/. With --json, the report is the whole output.

Usage: mix.py <folder> [--json]"""
import contextlib
import hashlib
import io
import json
import re
import subprocess
import sys
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

import checks
import fader
import film
import loudness
import meter
import soundbed
import sounds
import studio

RATE = 48000
BELL = (659.25, 987.77, 1318.51)     # E5, B5, E6.
LOW_BELL = (329.63, 493.88, 659.25)  # The same bell, one octave lower.
# A composed score with no level is this far under the voice in the band of the voice, on average and in its nearest beat.
CLEAR_VOICE, CLEAR_BEAT, ROOM = 18.0, 10.0, 0.5


def word_start(beat, word, last, where):
    """When the voice starts a word of one beat, in seconds from the start of the beat."""
    punctuation = ".,:?!;\"'()[]"
    target = word.strip(punctuation).lower()
    hits = [spoken["start"] for spoken in beat.take["words"] if spoken["text"].strip(punctuation).lower() == target]
    if not hits:
        said = " ".join(spoken["text"] for spoken in beat.take["words"])
        film.fail(f'{where}.word: the voice does not say "{word}" in beat {beat.index} of scene "{beat.scene}". It says: {said}')
    return hits[-1] if last else hits[0]


def anchor(spec, line, where):
    """A time in the film, in seconds, from one of three references: the film ("at", and a negative
    value counts from the end), the title card ("intro", a share of it), or a beat ("scene" and "beat",
    with "edge" for the end of its voice, or "word" for a word of it). "offset" moves the time."""
    if "at" in spec:
        base = spec["at"] if spec["at"] >= 0 else line.total + spec["at"]
    elif "intro" in spec:
        base = line.intro * spec["intro"]
    else:
        beat = line.beat(spec["scene"], spec.get("beat", 0))
        if "word" in spec:
            base = beat.start + word_start(beat, spec["word"], spec.get("last", False), where)
        else:
            base = beat.voice_end if spec.get("edge", "start") == "end" else beat.start
    return base + spec.get("offset", 0.0)


def lay_voice(root, line, samples):
    """The takes at their places, as one track with its peak at 0.89."""
    voice = np.zeros(samples, dtype=np.float32)
    for beat in line.beats:
        data, rate = sf.read(root / "audio" / beat.take["wav"], dtype="float32")
        if rate != RATE:
            data = resample_poly(data, RATE, rate).astype(np.float32)
        start = int(beat.start * RATE)
        voice[start:start + len(data)] += data[: max(0, samples - start)]
    peak = float(np.abs(voice).max()) if len(voice) else 0.0
    return voice / peak * 0.89 if peak > 0 else voice


def swell(seconds, center, width, db):
    """A rise of the pad around one moment: a bell curve that is `db` decibels under the voice at its top."""
    return 10 ** (db / 20) * np.exp(-((seconds - center) / width) ** 2)


def chime(samples, at, notes=BELL, gain=0.11, until=None):
    """A soft bell of three notes. With `until`, it fades over half a second and is silent from that time on."""
    out = np.zeros(samples, dtype=np.float32)
    start = int(at * RATE)
    length = min(samples - start, int(5 * RATE))
    t = np.arange(length) / RATE
    out[start:start + length] = soundbed.bell_samples(t, notes, gain)
    if until is not None:
        out[start:start + length] *= np.clip((until - (at + t)) / 0.5, 0, 1).astype(np.float32)
    return out


def default_swells(line, card):
    """Without a list in film.json: a swell under the title card, when the film has one, and under the last card.
    The last one starts a quarter of a second after the last word, so that the pad does not rise under the voice."""
    # The rise under the title card is as wide as the card allows, so that it is over when the first word starts.
    title = [{"intro": 0.5, "width": min(1.6, line.intro * 0.57)}] if line.intro > 0 else []
    last_word = {"scene": -1, "beat": -1, "edge": "end", "offset": 0.25}
    return title + [{"at": -2.4, "width": 1.6, "db": card + 1, "after": last_word}]


def default_chimes(line):
    """Without a list in film.json: a bell on the title card, when the film has one, and a fuller chord after the last word."""
    title = [{"at": 0.15, "gain": 0.075}] if line.intro > 0 else []
    return title + [{"scene": -1, "beat": -1, "edge": "end", "offset": 0.2, "gain": 0.1, "full": True}]


def pad_level(voice, seconds, line, levels, swells):
    """How loud the pad is over time, as a share of the level of the voice, and where the voice speaks."""
    level, spoke = soundbed.level(voice, RATE, levels["under"], levels["pause"])
    placed = []
    for index, spec in enumerate(swells):
        where = f"film.json: mix.swells[{index}]"
        center = anchor(spec, line, where)
        rise = swell(seconds, center, spec.get("width", 2.0), spec.get("db", levels["card"]))
        if "after" in spec:
            # The swell must not start under the last words, so it is cut before this time.
            rise = rise * (seconds > anchor(spec["after"], line, f'{where} "after"'))
        level = np.maximum(level, rise)
        placed.append(center)
    # The pad fades in over the first 1.5 seconds and out over the last 2.
    level *= np.clip(seconds / 1.5, 0, 1) * np.clip((line.total - seconds) / 2.0, 0, 1)
    return level, spoke, placed


def bells(samples, line, chimes):
    """All the chimes as one track, and the time of each. A chime with "full" gets a second, lower bell."""
    track, placed = np.zeros(samples, dtype=np.float32), []
    for index, spec in enumerate(chimes):
        where = f"film.json: mix.chimes[{index}]"
        at = anchor(spec, line, where)
        until = anchor(spec["until"], line, f'{where} "until"') if "until" in spec else None
        if not 0 <= at < line.total:
            film.fail(f"{where}: the chime is at {at:.2f} s, and the film is {line.total:.2f} s long. Give a time inside the film")
        if until is not None and until - at < 1.0:
            film.fail(f"{where}: the chime starts at {at:.2f} s and must be silent from {until:.2f} s. A bell needs one second to ring")
        bell = chime(samples, at, tuple(spec.get("notes", BELL)), spec.get("gain", 0.11), until)
        if until is not None and until < line.total:
            assert np.abs(bell[int(until * RATE):]).max() == 0, "the bell is silent from the time that the film gives"
        track = track + bell
        if spec.get("full"):
            # The last card gets a fuller chord: the same bell, and one an octave lower.
            low_until = until if until is not None and until - (at + 0.03) >= 1.0 else until
            low_bell = chime(samples, at + 0.03, LOW_BELL, 0.07, low_until)
            if low_until is not None and low_until < line.total:
                assert np.abs(low_bell[int(low_until * RATE):]).max() == 0, "the lower bell is silent from the time that the film gives"
            track = track + low_bell
        placed.append((at, until))
    return track, placed


def read_effect_wav(data, where):
    """Decode the mono source at its authored level and resample it to the mix rate."""
    try:
        with sf.SoundFile(io.BytesIO(data)) as source:
            if source.format not in ("WAV", "WAVEX", "RF64") or source.channels != 1 or not source.frames:
                film.fail(f"{where}: give a nonempty mono WAV")
            rate = source.samplerate
            samples = source.read(dtype="float32")
    except (ValueError, RuntimeError) as error:
        film.fail(f"{where}: cannot read the WAV ({error})")
    if not np.isfinite(samples).all():
        film.fail(f"{where}: the WAV contains nonfinite samples")
    return resample_poly(samples, RATE, rate) if rate != RATE else samples


def read_music(data, where, samples):
    """Decode a score to stereo at the mix rate, from the first sample of the film to the last. It has an RMS of 1
    where it sounds, so its level is one number and its own rises and falls stay."""
    try:
        with sf.SoundFile(io.BytesIO(data)) as source:
            if source.format not in ("WAV", "WAVEX", "RF64") or source.channels not in (1, 2) or not source.frames:
                film.fail(f"{where}: give a nonempty mono or stereo WAV")
            rate = source.samplerate
            score = source.read(dtype="float32", always_2d=True)
    except (ValueError, RuntimeError) as error:
        film.fail(f"{where}: cannot read the WAV ({error})")
    if not np.isfinite(score).all():
        film.fail(f"{where}: the WAV contains nonfinite samples")
    if rate != RATE:
        score = resample_poly(score, RATE, rate, axis=0).astype(np.float32)
    if score.shape[1] == 1:
        score = np.repeat(score, 2, axis=1)
    out = np.zeros((samples, 2), dtype=np.float32)
    length = min(samples, len(score))
    out[:length] = score[:length]
    # A score that is longer than the film fades out with it. One that was made to the length of the film keeps its
    # own end, and it can be some samples longer or stop at a level: the last 10 ms take the click from a cut.
    more = (len(score) - samples) / RATE
    fade = min(length, 2 * RATE if more > 0.25 else RATE // 100)
    out[length - fade:length] *= np.linspace(1, 0, fade, dtype=np.float32)[:, None]
    if abs(more) > 0.25:
        print(f"{where}: the score is {len(score) / RATE:.2f} s and the film is {samples / RATE:.2f} s: "
              + ("the score fades out over the last 2 s of the film" if more > 0 else f"the last {-more:.2f} s have no music")
              + ". Compose it to timing.json again, if the voice changed after it was made")
    level = sounding_level(out)
    if level <= 0:
        film.fail(f"{where}: the WAV is silent")
    return (out / level).astype(np.float32)


def sounding_level(score):
    """The RMS of a score where it sounds. Silence before, inside and after the music does not count: a score
    with a long silence at its end would come out louder than the same music without it."""
    hop = RATE // 5
    frames = max(1, -(-len(score) // hop))
    power = np.add.reduceat(np.sum(np.square(score, dtype=np.float64), axis=1), np.arange(frames) * hop) / (2 * hop)
    loud = power > power.max() * 1e-4  # 40 dB under the loudest fifth of a second.
    return np.sqrt(power[loud].mean()) if loud.any() else 0.0


def nearness(voice, bed, spoke, line):
    """How many decibels a score is under the voice in each beat, in the band of the voice, with the nearest beat first.
    The average of a film hides a loud passage under a sentence."""
    voice, sides = studio.voice_band(voice, RATE), [studio.voice_band(bed[:, side], RATE) for side in (0, 1)]
    found = []
    for beat in line.beats:
        part = slice(int(beat.start * RATE), int(beat.voice_end * RATE))
        said = spoke[part]
        if said.any():
            found.append((soundbed.decibels(voice[part][said]) - max(soundbed.decibels(side[part][said]) for side in sides), beat))
    return sorted(found, key=lambda pair: pair[0])


def effects(samples, line, entries, wavs):
    """Place each clip with its own gain and cutoff, in the order the author gives."""
    track, placed = np.zeros(samples, dtype=np.float32), []
    for index, spec in enumerate(entries):
        if not sounds.plain(spec):
            continue
        where = f"film.json: mix.effects[{index}]"
        at = anchor(spec, line, where)
        until = anchor(spec["until"], line, f'{where} "until"') if "until" in spec else None
        if not 0 <= at < line.total:
            film.fail(f"{where}: the effect is at {at:.2f} s, and the film is {line.total:.2f} s long. Give a time inside the film")
        if until is not None and until <= at:
            film.fail(f"{where}: the effect starts at {at:.2f} s and must be silent from {until:.2f} s. Give an until time after the start")
        start = int(at * RATE)
        end = int(min(line.total, until) * RATE) if until is not None else samples
        if "wav" in spec:
            name = spec["wav"]
            clip = read_effect_wav(wavs[name], f"{where}.wav ({name})")
            gain = spec.get("gain", 1.0)
        else:
            clip = soundbed.sound_effect(spec["sound"], RATE)
            gain = spec.get("gain", checks.SOUND_EFFECTS[spec["sound"]]["gain"])
        clip = clip[:max(0, end - start)] * gain
        # A cut fades only this clip. It must not change effects that already occupy the track.
        if len(clip) and end - start <= len(clip):
            fade = min(len(clip), int(0.02 * RATE))
            clip[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32) if fade > 1 else 0
        track[start:start + len(clip)] += clip
        placed.append((at, until))
    return track, placed


def loudness_of(sound):
    """The loudness of a WAV over all of it, in LUFS (BS.1770). A silent one has the floor of the meter, which is -70."""
    # FFmpeg also prints the path in UTF-8, and the code page of a machine can be another one.
    heard = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-i", str(sound), "-af", "ebur128", "-f", "null", "-"], check=True, capture_output=True, encoding="utf-8", errors="replace").stderr
    return float(re.search(r"I:\s+(-?[\d.]+) LUFS", heard[heard.rindex("Summary"):])[1])


def steady_gain(gain, samples, peak):
    """A filter that gives a mix one gain for all of it, and catches the peaks. `loudnorm` in one
    pass moves the gain all the time, and takes the difference between a quiet scene and a loud one out of a score."""
    # The limiter works at four times the rate, so that it sees the peaks between two samples. It looks 4 ms
    # ahead and gives each sample 4 ms late, so the chain takes the 4 ms from the start and keeps the end.
    late = RATE * 4 // 1000
    return (f"volume={gain:.3f}dB,apad=pad_len={RATE // 10},aresample={RATE * 4},"
            f"alimiter=limit={10 ** ((peak - 0.1) / 20):.4f}:attack=4:release=80:level=false,"
            f"aresample={RATE},atrim=start_sample={late}:end_sample={late + samples},asetpts=PTS-STARTPTS")


def write_sound(root, mix, voice, bed, alone, level, peak, steady=False):
    """The mix at its loudness for the render, and the tracks that a check can read. With a `peak`, its true peak is held there."""
    stills = root / "stills"
    stills.mkdir(exist_ok=True)
    raw = stills / "mix-raw.wav"
    sf.write(raw, mix, RATE, subtype="PCM_24")
    done = root / "narration.wav"
    write = lambda chain: subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-af", chain, "-ar", str(RATE), "-c:a", "pcm_s24le", str(done)], check=True)
    gain = level - max(loudness_of(raw), -69.0) if steady else 0.0
    ceiling = checks.TARGET["peak"] if peak is None else peak
    for turn in range(2 if peak is None else 5):
        write(steady_gain(gain, len(mix), ceiling) if steady else f"loudnorm=I={level:g}:TP={ceiling:g}:LRA=11")
        # The limiter takes a part of a large gain, so what it took is given one more time.
        short = level - loudness_of(done) if steady and turn == 0 else 0.0
        # A limiter at four times the rate leaves a little over its ceiling. A film that names its peak gets that peak.
        over = 0.0 if peak is None else (film.true_peak(done) or -np.inf) - peak
        short, over = short if 0.2 < short < 6 else 0.0, over if over > film.NEAR else 0.0
        if not short and not over:
            break
        gain, ceiling = gain + short, max(-9.0, ceiling - over)  # loudnorm goes no lower.
    sf.write(stills / "voice-only.wav", voice, RATE, subtype="PCM_16")
    sf.write(stills / "bed-only.wav", bed, RATE, subtype="PCM_24")
    if alone is not None:
        sf.write(stills / "effects-only.wav", alone, RATE, subtype="PCM_24")
    else:
        # The track of a list that is gone would be taken for the one of now.
        (stills / "effects-only.wav").unlink(missing_ok=True)


def report(line, mix, bed, powers, level, levels, spoke, track, parts, swells, chimes, named, music, laid):
    """Where the sounds of the mix are, because nobody hears it before the film is rendered."""
    print(f"film {line.total:.2f}s  beats {len(line.beats)}  peak {np.abs(mix).max():.3f}")
    name, speech = "pad" if music is None else "music", meter.integrated(powers["voice"][spoke])
    under = lambda where: f"{name} {speech - meter.integrated(powers['bed'][where]):.1f} LU under the voice"
    if line.intro > 0:
        intro = slice(0, int(line.intro * RATE))
        print(f"intro: {under(intro)}, {'effect' if named else 'chime'} peak {np.abs(track[intro]).max():.3f}")
    quiet = ~spoke if music is not None else ~spoke & (level >= 10 ** (levels["pause"] / 20) * 0.98)
    pauses = under(quiet) if quiet.any() else "none"
    times = [f"{at:.2f}s" for at, _ in chimes] + [f"{one.at:.2f}s" for one in laid if not one.bed]
    moved = f"swells at {', '.join(f'{at:.2f}s' for at in swells)}" if music is None else f"music peak {np.abs(bed).max():.3f}"
    print(f"{'long pauses' if music is None else 'pauses'}: {pauses}; {'effects' if named else 'chimes'} at {', '.join(times)}; {moved}")
    for at, until in chimes:
        if until is not None and named:
            print(f"the effect of {at:.2f}s is silent from {until:.2f}s")
        elif until is not None:
            # What sounds under the words that follow the bell: the voice, the bed at its usual level, and no bell.
            a, b = int((until + 0.5) * RATE), min(len(track), int((until + 1.0) * RATE))
            after = f"; from {until + 0.5:.2f}s to {until + 1.0:.2f}s, {under(slice(a, b))}, bell peak {np.abs(track[a:b]).max():.4f}" if b > a else ""
            print(f"the bell of {at:.2f}s is silent from {until:.2f}s{after}")
    if music is None:
        lengths = [end - start for start, end, _, _ in parts]
        print(f"pad: {len(parts)} chords, {min(lengths):.1f} to {max(lengths):.1f} s each; " + " ".join(chord for _, _, chord, _ in parts))


def report_sounds(laid, beds, voice, spoke, line, powers, nearest):
    """Where each sound is and how loud, because nobody hears the mix before the film is rendered."""
    reference = sounds.voice_loudness(voice, spoke)
    for one in sorted(laid, key=lambda one: one.start):
        moment = "" if one.bed or abs(one.at - one.start) < 0.005 else f", its moment at {one.at:.2f}s"
        print(f"  {one.start:7.2f}s to {one.end:7.2f}s  {'bed ' if one.bed else ''}{one.name}, {one.loud - reference:+.1f} LU beside the voice{moment}{', cut by the end of the film' if one.cut else ''}{', its start is before the start of the film' if one.late else ''}")
    for one, at, under, count in sounds.covered(voice, spoke, laid):
        less = f'a "level" of {np.floor(one.level - sounds.COVERS + under):.0f} or less' if one.level is not None else f'a "gain" of {one.gain * 10 ** ((under - sounds.COVERS) / 20):.2g} or less'
        beat = max((beat for beat in line.beats if beat.start <= at), key=lambda beat: beat.start, default=None)
        print(f"{one.where} ({one.name}) is {abs(under):.0f} dB {'under' if under >= 0 else 'over'} the voice at {at:.2f}s{f', in {beat.scene}/{beat.index}' if beat else ''}, in the band of the voice"
              + (f", and {count - 1} more of it" if count > 1 else "") + f": it can cover words. Move it to a pause, or give it {less}")
    if any(one.bed for one in laid) and spoke.any():
        near = meter.integrated(powers["voice"][spoke]) - meter.integrated(meter.power(beds)[spoke])
        print(f"beds {near:.1f} LU under the voice" + ("" if near >= nearest else f": under {nearest:g} LU a bed is too near to the voice. Lower its \"level\" by {np.ceil(nearest - near):.0f}"))


def scenes_of(line, samples):
    """Where the voice speaks in each scene, for the fader."""
    found = []
    for scene in line.scenes:
        beats = [beat for beat in line.beats if beat.scene == scene]
        found.append(fader.Scene(beats[0].start, beats[-1].voice_end, np.concatenate([loudness.said(beat, samples) for beat in beats])))
    return found


def main(found, _words, options):
    """Mix the film. With --json, the output is the report and nothing else, so the rest goes to the error stream."""
    if "--json" not in options:
        return conclude(found, *make(found))
    with contextlib.redirect_stdout(sys.stderr):
        line, measured, warnings = make(found)
    print(json.dumps(loudness.rounded({**measured, "advice": warnings, "notes": []})))
    conclude(found, line, measured, warnings)


def make(found):
    """Mix, measure and report."""
    root = found.root
    if found.plan is not None:
        composed, why = film.score_state(found)
        if not composed:
            film.fail(f"{found.score_wav} is not the score of this film: {why}. Compose it first: {found.next('score')}")
        if film.score_kept(found) is not None:
            print(why)
    line = film.place(found.timing)
    settings = found.mix
    levels = settings["levels"]
    samples = int(line.total * RATE)
    voice = lay_voice(root, line, samples)
    # A voice with no polish is the same in both channels.
    lead = studio.polish(voice, RATE) if settings["polish"] else np.repeat(voice[:, None], 2, axis=1)
    powers = {"voice": meter.power(lead)}

    # Decode and fingerprint the same bytes even if the author edits a WAV during the mix.
    wavs = film.authored_wavs(found, Path.read_bytes)
    music = settings["music"]
    if music is None:
        # The pad has no loop: the chord changes where a beat of the narration starts, a seeded random walk picks
        # each chord, and each scene has its own texture.
        parts = soundbed.plan(line.total, [beat.start for beat in line.beats], list(line.scenes.values()), seed=settings["seed"])
        pad = soundbed.pad(line.total, RATE, parts)
        seconds = np.arange(samples, dtype=np.float32) / RATE
        swells = settings["swells"] if settings["swells"] is not None else default_swells(line, levels["card"])
        level, spoke, swell_times = pad_level(voice, seconds, line, levels, swells)
    else:
        parts, swell_times = [], []
        pad = read_music(wavs[music["wav"]], f'film.json: mix.music.wav ({music["wav"]})', samples)
        speaking = studio.spoken(voice, RATE)
        if not speaking.any():
            film.fail("audio: no take has a sound, so there is no voice to set the level of the music against. Make the voice again")
        spoke = np.interp(np.arange(samples) * 100 / RATE, np.arange(len(speaking)) + 0.5, speaking.astype(np.float64)) > 0.5
        pad = studio.carve(pad, studio.room(speaking, music["attack"], music["release"], music["minPause"]), RATE, music["carve"], music["duck"])
        level = np.full(samples, 1.0 if music["level"] == "auto" else 10 ** (music["level"] / 20), dtype=np.float32)
    bed = pad * (level * 10 ** (soundbed.decibels(voice[spoke]) / 20))[:, None]
    given_level = None
    if music is not None and music["level"] == "auto":
        ride = fader.ride(powers["voice"], meter.power(bed), scenes_of(line, samples), found.target["under"], loudness.under)
        bed = (bed * (10 ** (ride.gain / 20))[:, None]).astype(np.float32)
        own = [f"{scene} {move:+.1f}" for scene, move in zip(line.scenes, ride.moves) if abs(move) >= 0.05]
        given_level = ride.level
        # A level that a person writes is 0 or less. The carve takes a part of the music, so the right level can be over 0.
        over = ". It is over 0, which only auto can be: lower mix.music.carve or mix.music.duck to write a level of your own" if ride.level > 0.05 else ""
        print(f"music level {ride.level:.1f}" + (f", and beside it, slowly at the change of a scene: {', '.join(own)}" if own else ", for all scenes") + over)
        if ride.held:
            print(f"the loudest moment of the score, at {ride.at:.1f}s in {list(line.scenes)[ride.kept]}, holds the other scenes under it")
    elif found.plan is not None and "level" not in found.given.get("mix", {}).get("music", {}):
        # A composed score has the largest level that leaves the voice clear: on average, and in the nearest beat.
        under = studio.band_level(voice, spoke, RATE) - studio.band_level(bed, spoke, RATE)
        more = float(np.clip(min(under - CLEAR_VOICE, nearness(voice, bed, spoke, line)[0][0] - CLEAR_BEAT) - ROOM, -7, 7))
        bed = (bed * 10 ** (more / 20)).astype(np.float32)
        given_level = music["level"] + more
        print(f"music level {given_level:.1f}, which leaves the voice clear. Give mix.music.level to choose another")
    powers["bed"] = meter.power(bed)

    named = settings["effects"] is not None
    if named:
        track, chime_times = effects(samples, line, settings["effects"], wavs)
    else:
        # A score has its own sounds for the title and the end, so a film with one has no bell that it did not ask for.
        chimes = settings["chimes"] if settings["chimes"] is not None else default_chimes(line) if music is None else []
        track, chime_times = bells(samples, line, chimes)
    # The sounds that have a place, a length or a room, and the beds under the scenes.
    placed, beds, laid = (None, None, [])
    if named and not all(map(sounds.plain, settings["effects"])):
        read = lambda name: read_effect_wav(wavs[name], f"film.json: mix.effects ({name})")
        placed, beds, laid = sounds.lay(samples, line, settings["effects"], film.marks(found), read, anchor, sounds.voice_loudness(voice, spoke))
        if any(one.bed for one in laid):
            beds = sounds.duck(beds, studio.spoken(voice, RATE), music)
    # The bed differs between the two channels, and the bells are a little quieter at the right.
    alone = np.stack([track, track * 0.92], axis=1)
    mix = lead + bed + alone
    if laid:
        mix = mix + placed + beds
        alone = alone + placed + beds
    peak = np.abs(mix).max()
    if peak > 0.97:
        mix = mix / peak * 0.97
    asked = checks.LOUDNESS if settings["loudness"] is None else settings["loudness"]
    write_sound(root, mix, lead if settings["polish"] else voice, bed, alone if alone.any() else None, asked, settings["peak"], steady=music is not None or bool(laid))
    # A build reads this record, and leaves a mix that is made from the timing and the film.json of now.
    film.write_mix_record(found, {name: hashlib.sha256(data).hexdigest() for name, data in wavs.items()}, given_level)
    report(line, mix, bed, powers, level, levels, spoke, track if not laid else np.abs(track) + np.abs(placed + beds).max(axis=1), parts, swell_times, chime_times, named, music, laid)
    if laid:
        report_sounds(laid, beds, voice, spoke, line, powers, found.target["under"][0])
    done = sf.read(root / "narration.wav", dtype="float32", always_2d=True)[0]
    measured = loudness.measure(line, powers["voice"], powers["bed"], meter.power(alone) if alone.any() else None, meter.power(done), film.true_peak(root / "narration.wav"), found.target)
    for row in loudness.table(measured):
        print(row)
    return line, measured, loudness.advice(found, measured, given_level)


def conclude(found, line, measured, warnings):
    """The last line of the step: how loud the film is, how far the music is under the voice, and what to change."""
    under = "" if measured["under"] is None else f", the {'pad' if found.mix['music'] is None else 'music'} {measured['under']:.1f} LU under the voice"
    summary = f"narration.wav is written: {line.total:.2f} s, {len(line.beats)} takes, {measured['loudness']:.1f} LUFS{under}."
    film.verdict(f"{summary} {' '.join(warnings) + ' Then mix again.' if warnings else 'Next: ' + found.next('check', '--motion')}")


if __name__ == "__main__":
    film.run(main, "mix", "mix.py <folder> [--json]", flags=("--json",))
