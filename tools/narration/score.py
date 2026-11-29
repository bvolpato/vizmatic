#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12,<3.13"
# dependencies = ["numpy", "scipy"]
# ///
"""Compose the score of a film from score.json, locked to the words of timing.json.

First the beat: the silence before a take gets longer, until the moment that the plan names is on a beat. The silence
goes into timing.json, beside the hold of the author, and script.json stays as it is. Then the music: compose.py
writes the notes, instruments.py plays them, and desk.py mixes them to the WAV that mix.music of film.json names.

An agent cannot hear the result, so it prints where each moment went, what each section plays, and the levels.

With --beat it stops after the beat. A plan that names a mark of the picture needs that: the picture follows the timing,
and its marks are known when the timing is.

Usage: score.py <folder> [--beat]"""
import dataclasses

import numpy as np

import checks
import compose
import desk
import film
import harmony
import tempo

RATE = desk.RATE


def clock(seconds):
    return f"{int(seconds // 60)}:{seconds % 60:05.2f}"


def bar_of(beat, sections, meter):
    """Where a beat is in its section, as the bar and the beat that a musician counts from 1."""
    start = max((section.start for section in sections if section.start <= beat), default=0)
    return f"{(beat - start) // meter + 1}.{(beat - start) % meter + 1}"


def report_beat(score, plan, sections, keyed):
    """Where each moment is, and how far it moved. The takes after it move with it."""
    beat = 60.0 / plan["tempo"]
    print(f"{plan['tempo']:g} beats in one minute, {plan['meter']} in a bar, {plan['key']}{'' if keyed else ', because score.json gives no key' if tempo.key_of_chords(plan) is None else ', from its chords'}")
    rows = [(place.beat, place) for place in (*score.sections, *score.moments) if place]
    for at, place in sorted(rows, key=lambda row: (row[0], row[1].field)):
        away = at * beat - place.spoken
        if not place.exact:
            note = "at its own time"
        elif place.beat == 0 and "sections" in place.field:
            note = "from the start of the film"
        elif abs(away) <= tempo.NEAR:
            line = "on a bar" if place.given.get("grid") == "bar" else "on the beat"
            note = line if not place.wait else f"{line}, {place.wait:+.3f} s of silence"
        else:
            note = f"the music starts {abs(away):.2f} s {'after' if away > 0 else 'before'} it"
        print(f"  {clock(place.spoken)}  {bar_of(at, sections, plan['meter']):>6s}  {place.field:13s} {place.label:32s} {note}")
    print(f"silence added: {sum(tempo.waits(score.timing)):.2f} s in {sum(wait > 0 for wait in tempo.waits(score.timing))} pauses")


def report_music(sections, notes, sound, speech, plan, line):
    beat = 60.0 / plan["tempo"]
    for section, own in zip(sections, notes):
        a, b = int(section.start * beat * RATE), int(min(line.total, section.end * beat) * RATE)
        energy = "-".join(f"{e:.2g}" for e in dict.fromkeys(section.energy))
        playing = [part for part in compose.PARTS if any(note.part == part for note in own)]
        print(f"  {clock(section.start * beat)}  {section.label:26s} {section.mood} {energy}, {desk.loudness(sound[a:b]):.1f} LUFS: {' '.join(chord.name for chord in section.chosen)} | {' '.join(playing)}{' | into: ' + ' '.join(section.lead_in) if section.lead_in else ''}")
    spoken = np.zeros(len(sound), dtype=bool)
    for a, b in speech.phrases:
        spoken[int(a * RATE):int(b * RATE)] = True
    if spoken.any() and not spoken.all():
        print(f"under the voice {desk.decibels(sound[spoken]):.1f} dB, in the pauses over {compose.PAUSE:g} s {desk.decibels(sound[~spoken]):.1f} dB")


def main(found, _words, options):
    name, target = found.score_wav, found.root / found.score_wav
    own = target.exists() and film.score_mark(target) is None
    base = tempo.authored(*checks.outline(found.script, found.voice), found.timing)
    plan = tempo.filled(found.plan, base["scenes"])
    score = tempo.align(base, found.plan)
    moved = tempo.waits(score.timing) != tempo.waits(found.timing)
    if moved:
        film.write_timing(found.root / "timing.json", score.timing)
    found = dataclasses.replace(found, timing=score.timing)
    if "--beat" in options:
        return film.verdict(f"timing.json {'has the new silence' if moved else 'has the beat of score.json'}. Next: {found.next('marks')}")
    line = film.place(score.timing)
    if moved and film.plan_marks(found.plan):
        film.fail(f"timing.json has new silence, so the marks of the picture moved. Read them again, and then compose: {found.next('marks')}")
    marks = film.marks(found, score=True)
    try:
        sections, notes, speech = compose.compose(plan, score, line, found.score_seed, marks)
    except compose.Misplaced as error:
        film.fail(f"score.json: {error}")
    report_beat(score, plan, sections, "key" in found.plan)
    beat = "timing.json has the new silence. " if moved else ""
    if own:
        return film.verdict(f"{name} is a file of your own, so it is left as it is. {beat}Move it away to compose a score. Next: {found.next('mix')}")
    kept = film.score_kept(found)
    if kept is not None:
        return film.verdict(f"{kept}. {beat}Next: {found.next('mix')}")
    inputs = film.score_inputs(found)
    if film.score_mark(target) == inputs:
        return film.verdict(f"{name} is the score of this timing and of this score.json, so it is left as it is. {beat}Next: {found.next('mix')}")
    sound = desk.mix(sections, notes, speech, 60.0 / plan["tempo"], line.total, found.score_seed, harmony.key_of(plan["key"])[0])
    samples = np.clip(np.round(sound * 8388607.0), -8388608, 8388607).astype("<i4").view(np.uint8).reshape(-1, 4)[:, :3].tobytes()
    film.write_score(target, samples, RATE, inputs)
    report_music(sections, notes, sound, speech, plan, line)
    film.verdict(f"{name} is written: {line.total:.2f} s, {len(sections)} sections, {sum(map(len, notes))} notes, {desk.loudness(sound):.1f} LUFS, peak {20 * np.log10(np.abs(sound).max() + 1e-9):.1f} dB. {beat}Next: {found.next('mix')}")


if __name__ == "__main__":
    film.run(main, "score", "score.py <folder> [--beat]", flags=("--beat",))
