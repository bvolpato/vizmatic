"""Lay the sounds of foley.py on the timeline of a film, each with its length, its place, its distance and its room.

An effect is on a word, on a time, or on a mark of the picture. One with a length goes from its time to its `until`. One
with no length puts its own moment on its time: the hit of a hit, the end of a riser, the nearest point of a thing that
goes by. A bed stays under a scene. It makes room for the voice as a score does: in the band of the voice, and slowly."""
from dataclasses import dataclass, field

import numpy as np
from scipy.signal import oaconvolve

import acoustics
import checks
import film
import foley
import studio
from acoustics import RATE

# An effect with only these keys, and one of the first five sounds or a WAV, is mixed as it always was: in mono, at its gain.
PLAIN = checks.ANCHOR_KEYS | {"sound", "wav", "gain", "until"}
COVERS = 6.0       # Decibels. An effect that is nearer to the voice than this, in the band of the voice, covers words.
OPENS = 0.35       # A picture opens this long before the first word of its scene, and the bed of the scene opens with it.


@dataclass
class Laid:
    """One sound on the timeline, for the report."""
    name: str
    start: float
    end: float
    at: float            # The time that its moment is on.
    bed: bool
    where: str
    level: float = 0.0   # The decibels that film.json adds, or None where it gives a gain.
    gain: float = 1.0
    cut: bool = False    # The film ends before it does.
    late: bool = False   # It starts before the film does, so its start is not heard.
    loud: float = -99.0  # Its own loudness in the mix, in LUFS, before anything else is added to it.
    first: int = 0       # The first twentieth of a second that it sounds in, and its power in each, in the band of the voice.
    band: object = field(repr=False, default=None)


def plain(spec):
    return set(spec) <= PLAIN and ("wav" in spec or "kind" not in checks.SOUND_EFFECTS[spec["sound"]])


def scene_of(line, scene):
    """The id of a scene, which film.json names by its id or by its place in the film."""
    return scene if isinstance(scene, str) else line.beat(scene, 0).scene


def marked(spec, line, marks, where):
    """The marks that an anchor names: one name can be many moments."""
    scene = scene_of(line, spec["scene"]) if "scene" in spec else None
    own = [mark for mark in marks if mark["name"] == spec["mark"] and scene in (None, mark["scene"])]
    if not own:
        inside = f' in the scene "{scene}"' if scene else ""
        names = ", ".join(sorted({mark["name"] for mark in marks})) or "none"
        film.fail(f'{where}.mark: no scene marks "{spec["mark"]}"{inside}. The marks of the film are: {names}. Mark the moment in the scene, with c.mark(\'{spec["mark"]}\')')
    return own


def times(spec, line, marks, where, anchor):
    """Each time of an effect, with what the picture says of it: (time, seconds or None, places or None, scene or None)."""
    if "mark" in spec:
        return [(mark["time"] + spec.get("offset", 0.0), mark.get("seconds"), mark.get("x"), mark["scene"]) for mark in marked(spec, line, marks, where)]
    return [(anchor(spec, line, where), None, None, scene_of(line, spec["scene"]) if "scene" in spec else None)]


def ending(spec, at, line, marks, where, anchor):
    """When an effect must be silent. A mark gives the first one after the start."""
    until = spec.get("until")
    if until is None:
        return None
    if "mark" not in until:
        return anchor(until, line, f'{where} "until"')
    later = [mark["time"] + until.get("offset", 0.0) for mark in marked(until, line, marks, f'{where} "until"')]
    after = [time for time in later if time > at]
    if not after:
        film.fail(f'{where} "until": no mark "{until["mark"]}" comes after {at:.2f} s, where the effect starts. They are at {", ".join(f"{time:.2f} s" for time in later)}')
    return min(after)


def stretch(scene, line):
    """The time of the picture of a scene, from its opening to its end. A bed that names a scene and no more has all of it."""
    ids = list(line.scenes)
    scene = scene_of(line, scene)
    first, last = scene == ids[0], scene == ids[-1]
    own = [beat for beat in line.beats if beat.scene == scene]
    return (line.intro if first else max(0.0, line.scenes[scene] - OPENS)), (line.total if last else own[-1].until + 0.25)


def loop(clip, seconds, rng):
    """A WAV that stays: laid again and again, with ends that cross."""
    x = clip if clip.ndim == 2 else np.stack([clip, clip], axis=1)
    if len(x) >= seconds * RATE:
        return x[:int(seconds * RATE)].copy()
    if len(x) < 4 * RATE:
        return np.tile(x, (int(seconds * RATE / len(x)) + 1, 1))[:int(seconds * RATE)]
    return foley.lay(x, seconds, rng)


def sound_of(spec, seconds, seed, across, read):
    """The samples of an effect at the loudness of a voice, its moment, and its level beside a voice in decibels."""
    if "wav" in spec:
        clip = read(spec["wav"])
        x = np.asarray(clip, dtype=np.float64)
        return (loop(x, seconds, foley.chance("wav", seed)) if spec.get("bed") else x), 0.0, None
    about = checks.SOUND_EFFECTS[spec["sound"]]
    if "kind" not in about:
        import soundbed
        return soundbed.sound_effect(spec["sound"], RATE).astype(np.float64), 0.0, 20 * np.log10(about["gain"])
    x, moment = foley.render(spec["sound"], seconds, spec.get("size", 1.0), spec.get("speed", 1.0), spec.get("pitch", 0.0), spec.get("material"), spec.get("seed", seed), fastest(across), across is not None or "pan" in spec)
    return x, moment, about["kind"]


def lay(samples, line, entries, marks, read, anchor, reference):
    """Every effect that has a place, as two stereo tracks: what hits and moves, with the room that it is in, and the beds.
    `reference` is the loudness of the voice. Returns the two tracks, and what was laid, in the order of film.json."""
    front, send, beds = (np.zeros((samples, 2), dtype=np.float32) for _ in range(3))
    laid, wet, takes = [], False, {}
    for index, spec in enumerate(entries):
        if plain(spec):
            continue
        where, name = f"film.json: mix.effects[{index}]", spec.get("sound") or spec["wav"]
        about = checks.SOUND_EFFECTS.get(spec.get("sound"), {})
        bed = bool(spec.get("bed"))
        for at, moves, across, scene in times(spec, line, marks or [], where, anchor):
            end = ending(spec, at, line, marks or [], where, anchor)
            if bed and "scene" in spec and not {"beat", "word", "edge", "mark", "offset"} & set(spec):
                at, whole = stretch(scene, line)
                end = whole if end is None else end
            elif bed and end is None:
                # A bed that starts inside a scene ends with the scene, and one that names no scene goes to the end of the film.
                end = at + spec["seconds"] if "seconds" in spec else stretch(scene, line)[1] if scene else line.total
            if not 0 <= at < line.total:
                film.fail(f"{where}: the effect is at {at:.2f} s, and the film is {line.total:.2f} s long. Give a time inside the film")
            if end is not None and end <= at:
                film.fail(f"{where}: the effect starts at {at:.2f} s and must be silent from {end:.2f} s. Give an until time after the start")
            # The length comes from the film, from the move in the picture, or from the sound itself.
            length = (end - at) if end is not None else spec.get("seconds", moves)
            spans = end is not None or moves is not None
            # Two of one sound are two takes of it.
            takes[name] = takes.get(name, -1) + 1
            x, moment, level = sound_of(spec, length, takes[name], across, read)
            fits = about.get("lasts") in ("gesture", "run", "loop") or bed
            start = at if spans and fits else at - moment
            keep = None if end is None or (about.get("lasts") == "gesture") else end - start
            x = acoustics.place(far_of(x, spec), places(spec, across))
            x = shape(x, spec, about, bed, keep)
            gain = level_of(spec, level, bed, reference)
            distance = spec.get("distance", 1.0)
            track = beds if bed else front
            begin = int(round(start * RATE))
            late = -begin > RATE // 4
            if begin < 0:
                x, begin = acoustics.edges(x[-begin:], 0.005, 0.0), 0
            n, cut = min(len(x), samples - begin), len(x) - (samples - begin) > RATE // 4
            if 0 < n < len(x):
                x = acoustics.edges(x[:n].copy(), 0.0, 0.02)
            heard = x[:n] * gain if n > 0 else np.zeros((1, 2))
            if n > 0:
                track[begin:begin + n] += heard
                if not bed and about.get("kind") != "place":
                    send[begin:begin + n] += heard * acoustics.wet(distance)
                    wet = True
            first, power = band_of(heard, begin)
            laid.append(Laid(name, begin / RATE, min(line.total, (begin + max(n, 0)) / RATE), at, bed, where, level=None if "gain" in spec else spec.get("level", 0.0), gain=spec.get("gain", 1.0),
                             cut=cut, late=late, loud=acoustics.loudness(heard, *((0.4, 0.8) if bed else ())), first=first, band=power))
    if wet:
        answer = acoustics.small_room()
        for side in range(2):
            # Each wall gives a part of the sound to the other side.
            front[:, side] += oaconvolve(0.75 * send[:, side] + 0.25 * send[:, 1 - side], answer[:, side].astype(np.float32))[:samples]
    return front, beds, laid


def fastest(across):
    """Where in its time a thing that moves is at its fastest, from 0 to 1. Air is loudest there."""
    if not np.ndim(across) or len(across) < 4:
        return None
    speed = np.convolve(np.abs(np.diff(across)), np.ones(3) / 3, mode="same")
    return float(np.clip((np.argmax(speed) + 0.5) / len(speed), 0.2, 0.8)) if speed.max() > 0.004 else None


def far_of(x, spec):
    return acoustics.far(x, spec["distance"]) if "distance" in spec else x


def places(spec, across):
    """Where a sound is, from -1 to 1: what film.json says, or where the thing is in the picture. A thing at the edge of
    the picture is not all the way in one speaker."""
    if "pan" in spec:
        return spec["pan"]
    if across is None:
        return 0.0
    return np.clip(np.asarray(across, dtype=float) * 0.75, -0.9, 0.9) if np.ndim(across) else float(np.clip(across * 0.75, -0.9, 0.9))


def shape(x, spec, about, bed, keep):
    """The ends of a sound. One that stays comes and goes softly, and one that is cut fades in 20 ms."""
    if keep is not None and keep * RATE < len(x):
        x = acoustics.edges(x[:max(1, int(keep * RATE))].copy(), 0.0, 0.02)
    soft = spec.get("fade", 0.8 if bed else 0.12 if about.get("lasts") == "loop" else 0.0)
    if soft:
        soft = min(soft, len(x) / RATE / 2)
        # A machine that starts with a clunk starts with it.
        x = acoustics.edges(x, 0.0 if spec.get("sound") == "tape" and not bed and "fade" not in spec else soft, 1.5 * soft if bed and "fade" not in spec else soft)
    return x


def level_of(spec, level, bed, reference):
    """The gain of a sound. A WAV and the first five sounds have a level of their own. The others are beside the voice."""
    more = 10 ** (spec.get("level", 0.0) / 20)
    if "gain" in spec:
        more = spec["gain"]
    if isinstance(level, str):
        beside = checks.BED if bed else checks.KINDS[level]
        return more * 10 ** ((reference + beside) / 20)
    if "wav" in spec:
        return more
    return more if "gain" in spec else more * 10 ** (level / 20)


def voice_loudness(voice, spoke):
    """The loudness of the voice where it speaks, in LUFS, as it is in the mix: the same at both sides."""
    if not np.any(spoke):
        return -20.0
    return float(-0.691 + 10 * np.log10(2 * np.mean(np.square(acoustics.weighted(voice.astype(np.float64))[spoke])) + 1e-12))


def duck(beds, speaking, music):
    """The beds make room for the voice, with the settings of a score."""
    how = {**checks.MUSIC, **{key: value for key, value in (music or {}).items() if key != "wav"}}
    return studio.carve(beds, studio.room(speaking, how["attack"], how["release"], how["minPause"]), RATE, how["carve"], how["duck"])


HOP = RATE // 20


def band_of(heard, begin):
    """The power of a sound in the band of the voice, on its louder side, for each twentieth of a second of the film."""
    first, lead = begin // HOP, begin % HOP
    x = np.concatenate([np.zeros((lead, 2)), heard, np.zeros((-(lead + len(heard)) % HOP, 2))])
    power = [np.square(studio.voice_band(x[:, side], RATE), dtype=np.float64).reshape(-1, HOP).mean(axis=1) for side in (0, 1)]
    return first, np.maximum(*power)


def covered(voice, spoke, laid):
    """The effects that cover words: where one is nearly as loud as the voice in the band of the voice, for longer than a
    syllable or two. Each is measured alone, so a loud sound does not make its neighbors loud. Returns the worst place of
    each effect of film.json: (what, when, how far under the voice, how many of its sounds)."""
    if not laid or not np.any(spoke):
        return []
    n = len(voice) // HOP
    said = np.square(studio.voice_band(voice, RATE)[:n * HOP], dtype=np.float64).reshape(n, HOP).mean(axis=1) + 1e-14
    speaks = spoke[:n * HOP].reshape(n, HOP).mean(axis=1) > 0.8
    # The level of the phrase around, because a voice has small gaps and soft ends.
    words = np.convolve(said, np.ones(21) / 21, mode="same") / np.maximum(0.2, np.convolve(speaks, np.ones(21) / 21, mode="same"))
    found = {}
    for one in laid:
        if one.bed:
            continue
        heard = one.band[:max(0, n - one.first)]
        part = slice(one.first, one.first + len(heard))
        near = speaks[part] & (heard > words[part] * 10 ** (-COVERS / 10))
        if near.sum() * HOP / RATE >= 0.3:
            ratio = np.where(near, heard / words[part], 0)
            k = int(np.argmax(ratio))
            worst, at, under, count = found.get(one.where, (one, 0.0, 99.0, 0))
            here = -10 * np.log10(ratio[k])
            found[one.where] = (one, (one.first + k) * HOP / RATE, here, count + 1) if here < under else (worst, at, under, count + 1)
    return list(found.values())
