"""The checks of the files of a film, in one place: film.json, script.json, score.json, and the timing against them.

Every step runs them before it does anything, so a mistake in a file is one line that names the file,
the field, what is wrong and what is allowed, and never a stack of the tool that met it first."""
import hashlib
import json
import math
import re
import shutil
from pathlib import Path

import harmony
import tempo
from tempo import words_of

# A scene id goes into the names of files, so it has letters, digits and hyphens only.
SCENE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9-]*\Z")
MOVIE_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9._-]*\Z")
# A cue id is a name that a scene types.
CUE_ID = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*\Z")
# A variable of the environment.
VARIABLE = re.compile(r"[A-Za-z_][A-Za-z0-9_]*\Z")
# The voice step speaks American English, and these are the two families of Kokoro voices for it.
VOICE_NAME = re.compile(r"a[fm]_[a-z]+\Z")

VOICE = {"name": "af_heart", "speed": 1.12}
LEVELS = {"under": -22.0, "pause": -15.0, "card": -10.0}
# A score of the film's own, in place of the pad. It keeps its level, and makes room for the voice in the band of
# the voice only: `level` and `duck` and `carve` are in decibels.
MUSIC = {"level": -13.0, "carve": 9.0, "duck": 1.5, "attack": 2.0, "release": 3.0, "minPause": 2.5}
LOUDNESS = -16.0
# What a mix is measured against, as a broadcast meter hears it: how far the music of a scene is under the voice in LU, and
# the true peak of the film in dBFS, also after the codec of the movie. Its loudness is the one that the mix is made at.
TARGET = {"under": [8.0, 12.0], "peak": -1.5}
# The decibels that a section of a score can have beside those of its energy.
SECTION_LEVEL = (-12.0, 6.0)
# The WAV of a composed score, for a film that names no other. Git ignores the folder, as it ignores the takes.
COMPOSED = "audio/score.wav"
TIMELINE = {"intro": 0.0, "pause": 0.6, "gap": 0.4, "tail": 0.5}
RENDER = {"workers": 6, "draftWorkers": 3}
HOLD = 0.25
ANCHOR_KEYS = {"at", "intro", "scene", "beat", "word", "last", "edge", "offset"}
SWELL_KEYS = ANCHOR_KEYS | {"width", "db", "after"}
CHIME_KEYS = ANCHOR_KEYS | {"gain", "notes", "until", "full"}
# Shared metadata for validation, synthesis, and quiet mixing. This catalog needs no audio packages.
# The first five are mono, and `gain` is their peak. They stay as they are: films have them.
# The others come from foley.py. `lasts` says what gives a sound its length. A "hit" has its own. A "gesture" is one move,
# made as long as the film asks. A "run" is an event that comes again and again. A "loop" stays. `kind` sets how loud it is
# beside the voice. The first of `materials` is the one that a film gets when it names none.
SOUND_EFFECTS = {
    "tap": {"description": "A short wooden tap.", "seconds": 0.14, "gain": 0.045},
    "slide": {"description": "A soft brush that sweeps into motion.", "seconds": 0.32, "gain": 0.035},
    "latch": {"description": "A two-part mechanical catch.", "seconds": 0.26, "gain": 0.05},
    "resolve": {"description": "A rounded two-note resolution with a short tail.", "seconds": 0.76, "gain": 0.045},
    "bell": {"description": "The original soft three-note bell.", "seconds": 5.0, "gain": 0.05},
    # Air.
    "whoosh": {"description": "Air around a thing that moves past. Its moment is its fastest point.", "seconds": 0.8, "lasts": "gesture", "kind": "air", "moment": "fastest"},
    "flyby": {"description": "A thing that goes by from left to right, with its change of pitch. Its moment is the nearest point.", "seconds": 1.6, "lasts": "gesture", "kind": "air", "moment": "nearest", "crosses": True},
    "cloth": {"description": "Cloth that moves: a sleeve, a curtain, a flag.", "seconds": 0.8, "lasts": "gesture", "kind": "touch"},
    "wind": {"description": "Wind with gusts and a howl.", "seconds": 8.0, "lasts": "loop", "kind": "place"},
    # Blows, and what leads to one.
    "impact": {"description": "A blow in a large space. Felt is soft, stone breaks, wood splits, and metal rings.", "seconds": 4.5, "lasts": "hit", "kind": "blow", "materials": ("stone", "felt", "wood", "metal", "glass")},
    "sub": {"description": "One deep hit that is felt more than heard.", "seconds": 1.9, "lasts": "hit", "kind": "blow"},
    "boom": {"description": "A large, far explosion that rolls away.", "seconds": 6.0, "lasts": "hit", "kind": "blow"},
    "bass-drop": {"description": "A tone that falls under everything.", "seconds": 2.3, "lasts": "hit", "kind": "blow"},
    "riser": {"description": "Air and tones that rise, and stop. Its moment is its end.", "seconds": 2.4, "lasts": "gesture", "kind": "air", "moment": "end"},
    "reverse": {"description": "A cymbal and a chord that come backward. Its moment is its end.", "seconds": 1.6, "lasts": "gesture", "kind": "air", "moment": "end"},
    # Things that are pressed.
    "click": {"description": "A mouse button, down and up.", "seconds": 0.22, "lasts": "hit", "kind": "touch"},
    "switch": {"description": "A light switch that snaps.", "seconds": 0.3, "lasts": "hit", "kind": "touch", "moment": "snap"},
    "button": {"description": "A large button of a machine, down and back.", "seconds": 0.42, "lasts": "hit", "kind": "touch"},
    "keyboard": {"description": "A key of a keyboard. A longer one is a person who types.", "seconds": 0.2, "lasts": "run", "kind": "touch"},
    "typewriter": {"description": "A typewriter. A longer one is a person who types.", "seconds": 0.28, "lasts": "run", "kind": "touch"},
    "shutter": {"description": "A camera takes a picture.", "seconds": 0.5, "lasts": "hit", "kind": "touch"},
    "projector": {"description": "A film projector: its claw, its motor and its fan.", "seconds": 6.0, "lasts": "loop", "kind": "place"},
    "tape": {"description": "A tape machine that starts, and runs with its hiss.", "seconds": 4.0, "lasts": "loop", "kind": "touch"},
    # Paper, pen and chalk.
    "paper-slide": {"description": "A sheet that slides on a table.", "seconds": 0.5, "lasts": "gesture", "kind": "touch"},
    "page": {"description": "A page that turns. Its moment is the turn.", "seconds": 0.8, "lasts": "gesture", "kind": "touch", "moment": "turn"},
    "tear": {"description": "Paper that is torn.", "seconds": 0.7, "lasts": "gesture", "kind": "touch"},
    "crumple": {"description": "Paper that is crushed in a hand.", "seconds": 1.1, "lasts": "gesture", "kind": "touch"},
    "pen": {"description": "A pen that writes on paper.", "seconds": 1.2, "lasts": "run", "kind": "touch"},
    "chalk": {"description": "Chalk that writes on a board.", "seconds": 1.4, "lasts": "run", "kind": "touch"},
    # Small things on a table.
    "coin": {"description": "A coin that falls, bounces and spins down.", "seconds": 1.75, "lasts": "hit", "kind": "hit", "materials": ("wood", "stone", "glass", "metal", "felt")},
    "die": {"description": "One die that lands and settles.", "seconds": 0.75, "lasts": "hit", "kind": "hit", "materials": ("wood", "felt", "stone", "glass", "metal")},
    "dice": {"description": "Two dice that roll for a time, and come to rest at the end of it. Its moment is the first contact.", "seconds": 1.5, "lasts": "gesture", "kind": "hit", "materials": ("wood", "felt", "stone", "glass", "metal")},
    "card": {"description": "A card that is flipped. Its moment is the snap.", "seconds": 0.38, "lasts": "hit", "kind": "touch", "moment": "snap"},
    # Wood, metal, glass, stone.
    "knock": {"description": "Knuckles on a door, three times. A longer one is more knocks.", "seconds": 0.62, "lasts": "run", "kind": "hit", "materials": ("wood", "metal", "glass", "stone")},
    "clank": {"description": "Iron that falls on iron, and rattles until it lies still.", "seconds": 4.0, "lasts": "hit", "kind": "hit"},
    "glass-ting": {"description": "The ting of a glass.", "seconds": 3.6, "lasts": "hit", "kind": "hit"},
    "glass-break": {"description": "Glass that breaks, and its pieces that fall.", "seconds": 1.5, "lasts": "hit", "kind": "hit"},
    "stone-slide": {"description": "A heavy block of stone that slides and stops.", "seconds": 1.8, "lasts": "gesture", "kind": "hit"},
    # Machines that a hand moves.
    "gears": {"description": "Wheels with teeth that turn.", "seconds": 4.0, "lasts": "loop", "kind": "place"},
    "ratchet": {"description": "A ratchet that turns, fast in the middle.", "seconds": 1.1, "lasts": "gesture", "kind": "touch"},
    "lock": {"description": "A key goes in and turns, and the bolt moves. Its moment is the bolt.", "seconds": 1.25, "lasts": "hit", "kind": "hit", "moment": "bolt"},
    "door-open": {"description": "A latch, and a door that creaks open.", "seconds": 2.0, "lasts": "hit", "kind": "hit", "materials": ("wood", "metal"), "moment": "latch"},
    "door-close": {"description": "A door that falls shut. A size of 2 is a heavy one. Its moment is the slam.", "seconds": 1.6, "lasts": "hit", "kind": "hit", "materials": ("wood", "metal"), "moment": "slam"},
    "drawer": {"description": "A drawer that slides out to its stop.", "seconds": 0.9, "lasts": "gesture", "kind": "hit", "materials": ("wood", "metal")},
    "steps": {"description": "Steps of a person.", "seconds": 2.2, "lasts": "run", "kind": "hit", "materials": ("wood", "stone", "snow")},
    # Water and fire.
    "drip": {"description": "A drop that falls in water. A longer one drips.", "seconds": 0.5, "lasts": "run", "kind": "touch"},
    "pour": {"description": "Water that fills a glass, with the tone that goes up.", "seconds": 2.4, "lasts": "gesture", "kind": "hit"},
    "splash": {"description": "A thing that falls in water.", "seconds": 1.9, "lasts": "hit", "kind": "hit"},
    "waves": {"description": "The sea on a beach.", "seconds": 13.0, "lasts": "loop", "kind": "place"},
    "river": {"description": "A small river over stones.", "seconds": 8.0, "lasts": "loop", "kind": "place"},
    "rain": {"description": "Rain. A size of 2 is heavy rain.", "seconds": 8.0, "lasts": "loop", "kind": "place"},
    "fire": {"description": "A wood fire that crackles.", "seconds": 8.0, "lasts": "loop", "kind": "place"},
    # People.
    "heartbeat": {"description": "A heart, at 66 beats in one minute.", "seconds": 3.2, "lasts": "run", "kind": "hit"},
    "breath": {"description": "One breath, in and out.", "seconds": 3.0, "lasts": "gesture", "kind": "touch"},
    "crowd": {"description": "A room full of people who talk. No word can be heard.", "seconds": 8.0, "lasts": "loop", "kind": "place"},
    # Machines and places.
    "station-bell": {"description": "The bell on the platform of a station.", "seconds": 5.0, "lasts": "run", "kind": "tone"},
    "train": {"description": "A train that goes by from left to right. Its moment is the nearest point.", "seconds": 8.0, "lasts": "gesture", "kind": "air", "moment": "nearest", "crosses": True},
    "engine": {"description": "A motor that runs.", "seconds": 6.0, "lasts": "loop", "kind": "place"},
    "servers": {"description": "A room of machines: fans, air and a disk now and then.", "seconds": 8.0, "lasts": "loop", "kind": "place"},
    "buzz": {"description": "The hum of electricity through something loose.", "seconds": 3.0, "lasts": "loop", "kind": "touch"},
    "spark": {"description": "Electric sparks.", "seconds": 0.8, "lasts": "gesture", "kind": "hit"},
    "data": {"description": "Short tones of a machine that counts.", "seconds": 1.0, "lasts": "run", "kind": "touch"},
    "radio": {"description": "A radio between two stations.", "seconds": 2.5, "lasts": "loop", "kind": "touch"},
    "radar": {"description": "A ping of a radar, with its sweep.", "seconds": 1.4, "lasts": "run", "kind": "tone"},
    "sonar": {"description": "A ping under water, and what the sea gives back.", "seconds": 4.4, "lasts": "run", "kind": "tone"},
    "clock": {"description": "A clock that ticks, two times in one second.", "seconds": 2.1, "lasts": "run", "kind": "touch"},
    "alarm": {"description": "An alarm with two tones.", "seconds": 1.5, "lasts": "run", "kind": "tone"},
    # Tones.
    "success": {"description": "Three warm notes that go up.", "seconds": 2.0, "lasts": "hit", "kind": "tone"},
    "failure": {"description": "Two dark notes that go down.", "seconds": 1.5, "lasts": "hit", "kind": "tone"},
    "shimmer": {"description": "Many small lights: high bells and air.", "seconds": 2.6, "lasts": "gesture", "kind": "tone"},
}
# How loud each kind is where it is loudest, in decibels beside the voice. A sound in a bed is at BED.
KINDS = {"blow": 1.0, "hit": -5.0, "air": -8.0, "tone": -9.0, "touch": -11.0, "place": -15.0}
BED = -20.0
MARK_KEYS = {"mark"}
# What a film can say of a sound of foley.py, and of any sound that has a place.
SHAPE_KEYS = {"size": (0.25, 4.0), "speed": (0.25, 4.0), "pitch": (-24.0, 24.0)}
PLACE_OF_SOUND = {"pan", "distance", "level", "fade", "bed"}
EFFECT_KEYS = ANCHOR_KEYS | MARK_KEYS | {"sound", "wav", "gain", "until", "seconds", "material", "seed", *SHAPE_KEYS, *PLACE_OF_SOUND}
MATERIALS = tuple(dict.fromkeys(material for about in SOUND_EFFECTS.values() for material in about.get("materials", ())))
# The moments that the scenes mark for the sound. Git ignores the folder.
MARKS = "audio/marks.json"

# What a plan can ask for in score.json. compose.py plays them.
MOODS = ("calm", "intimate", "wonder", "tense", "drive", "triumph", "mystery", "night", "machine", "chase", "lab", "heist", "launch", "heart")
INSTRUMENTS = ("pad", "drone", "air", "shimmer", "strings", "spiccato", "choir", "horns", "lead", "solo", "keys", "pluck", "mallet", "pizz", "seq", "ping", "bells", "bass", "pulse", "upright", "sub", "kick", "softkick", "clap", "snap", "brush", "hats", "shaker", "toms", "taiko", "tick")
LEAD_INS = ("riser", "reverse", "fill", "impact", "drop", "bell", "taiko")
ACCENTS = ("bell", "hit", "taiko", "impact", "drop", "snap", "none")
PLACE_KEYS = {"scene", "beat", "word", "last", "edge"}
MOMENT_KEYS = PLACE_KEYS | {"grid", "accent", "mark"}
# What a section can name inside itself, and how long each one lasts.
GESTURES = {"rests": {"seconds"}, "stops": {"seconds"}, "hits": set()}
SECTION_KEYS = PLACE_KEYS | {"grid", "until", "mood", "energy", "chords", "bars", "instruments", "add", "without", "into", "level", "arc", *GESTURES}
SCORE_KEYS = {"tempo", "meter", "key", "mood", "seed", "maxWait", "keep", "sections", "moments"}

# What each step reads beside film.json and script.json: the timing, the takes of the voice, and programs.
# A build starts with the voice, so it does not need a timing. Its later steps do: "render" is the build
# after its voice step, and "record" writes the timing of a picture beside its movie.
STEPS = {
    "voice": {},
    "draft": {},
    "build": {"programs": ["ffmpeg", "ffprobe"]},
    "render": {"takes": True, "programs": ["ffmpeg", "ffprobe"]},
    "record": {"timing": True, "programs": ["ffmpeg"]},
    "score": {"timing": True, "offBeat": True, "compose": True},
    "marks": {"timing": True},
    "mix": {"takes": True, "programs": ["ffmpeg"]},
    "loudness": {"timing": True, "programs": ["ffmpeg"]},
    "check": {"timing": True},
    "cost": {"timing": True},
    "poster": {},
    "stills": {"timing": True},
    "sheet": {"timing": True},
    # These two help an author to correct a plan, so they work beside one that cannot be where it wants.
    "beats": {"timing": True, "offBeat": True},
    "transcribe": {"takes": True, "offBeat": True},
    "sync": {"takes": True, "programs": ["ffprobe", "ffmpeg"]},
    "lag": {"takes": True},
    "probe": {"programs": ["ffprobe", "ffmpeg"]},
    "resound": {"takes": True, "programs": ["ffprobe", "ffmpeg"]},
}
# A WAV file with no sound is its header alone: 44 bytes.
EMPTY_WAV = 44


class Report:
    """The problems of the files of a film, one line each."""

    def __init__(self):
        self.lines = []

    def add(self, file, field, wrong, allowed):
        self.lines.append(f"{file}: {field}: {wrong}. {allowed}")


def number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def whole(value):
    return isinstance(value, int) and not isinstance(value, bool)


def pan(value):
    return number(value) and -1 <= value <= 1


def shown(value):
    return json.dumps(value) if not isinstance(value, (dict, list)) else type(value).__name__


def read(path, report, missing=None):
    """The content of a JSON file, or None with a problem in the report."""
    if not path.exists():
        if missing:
            report.add(path.name, "the file", "is missing", missing)
        return None
    try:
        return json.loads(path.read_text())
    except json.JSONDecodeError as error:
        report.add(path.name, f"line {error.lineno}", f"is not valid JSON ({error.msg})", "Correct the file")
        return None


def keys(given, known, file, field, report):
    for key in sorted(set(given) - set(known)):
        report.add(file, f"{field}{key}", "unknown key", f"The keys are: {', '.join(sorted(known))}")


def check_anchor(spec, file, field, extra, report):
    """One time of the mix: in the film, as a share of the title card, or at a beat."""
    if not isinstance(spec, dict):
        return report.add(file, field, f"{shown(spec)} is not an object", 'Give a time, such as { "scene": "hook", "beat": 0 }')
    keys(spec, ANCHOR_KEYS | extra, file, f"{field}.", report)
    given = [key for key in ("at", "intro", "scene") if key in spec]
    if "mark" in extra and "mark" in spec:
        # A mark is a time by itself. A scene beside it keeps to the marks of that scene.
        for key in sorted({"at", "intro", "beat", "word", "last", "edge"} & set(spec)):
            report.add(file, f"{field}.{key}", 'is beside "mark", which is a time by itself', 'Keep one of the two. "scene" and "offset" can stay')
    elif len(given) != 1:
        report.add(file, field, f"has {' and '.join(given) or 'no time'}", 'Give one of "at", "intro" and "scene"' + (', or a "mark" of the picture' if "mark" in extra else ""))
    rules = {
        "at": (number, "a time in seconds, and a negative time counts from the end"),
        "intro": (lambda v: number(v) and 0 <= v <= 1, "a share of the title card, from 0 to 1"),
        "scene": (lambda v: isinstance(v, str) or whole(v), "the id of a scene, or its place in the film such as 0 and -1"),
        "beat": (whole, "the place of a beat in its scene, such as 0 and -1"),
        "word": (lambda v: isinstance(v, str) and v, "a word that the beat says"),
        "last": (lambda v: isinstance(v, bool), "true or false"),
        "edge": (lambda v: v in ("start", "end"), '"start" or "end"'),
        "offset": (number, "seconds"),
        "width": (lambda v: number(v) and v > 0, "seconds, more than 0"),
        "db": (number, "decibels under the voice, such as -10"),
        "gain": (lambda v: number(v) and v > 0, "a number over 0, such as 0.11"),
        "notes": (lambda v: isinstance(v, list) and 1 <= len(v) <= 4 and all(number(n) and n > 0 for n in v), "one to four frequencies in hertz"),
        "full": (lambda v: isinstance(v, bool), "true or false"),
        "sound": (lambda v: isinstance(v, str) and v in SOUND_EFFECTS, f"a sound name: {', '.join(SOUND_EFFECTS)}"),
        "mark": (lambda v: isinstance(v, str) and CUE_ID.match(v), "the name of a mark of the picture, as c.mark('lands') gives it"),
        "seconds": (lambda v: number(v) and 0.05 <= v <= 1800, "seconds, 0.05 or more"),
        "material": (lambda v: v in MATERIALS, f"one of: {', '.join(MATERIALS)}"),
        "seed": (lambda v: whole(v) and v >= 0, "a whole number, 0 or more. Another seed is another take of the sound"),
        "pan": (lambda v: pan(v) or (isinstance(v, list) and len(v) == 2 and all(map(pan, v))), "a place from -1 (left) to 1 (right), or two for a sound that moves, such as [-0.8, 0.8]"),
        "distance": (lambda v: number(v) and 0.3 <= v <= 300, "meters from 0.3 to 300. 1 is near, and 30 is far"),
        "level": (lambda v: number(v) and -36 <= v <= 18, "decibels beside the level that the sound has, from -36 to 18, such as -6"),
        "fade": (lambda v: number(v) and 0 <= v <= 20, "seconds from 0 to 20"),
        "bed": (lambda v: isinstance(v, bool), "true for a sound that stays under a scene and makes room for the voice"),
        **{key: (lambda v, low=low, high=high: number(v) and low <= v <= high, f"a number from {low:g} to {high:g}" + (", in half steps" if key == "pitch" else ". 1 is as it is")) for key, (low, high) in SHAPE_KEYS.items()},
    }
    for key, (valid, allowed) in rules.items():
        if key in spec and not valid(spec[key]):
            report.add(file, f"{field}.{key}", f"{shown(spec[key])} is not allowed", f"Give {allowed}")
    for key in ("until", "after"):
        if key in spec and key in extra:
            check_anchor(spec[key], file, f"{field}.{key}", MARK_KEYS & extra, report)


def check_effect_sound(spec, file, field, report):
    """What an effect says of its sound. A key that the sound does not have would do nothing, and look like one that works."""
    about = SOUND_EFFECTS.get(spec.get("sound")) if isinstance(spec.get("sound"), str) else None
    if "gain" in spec and "level" in spec:
        report.add(file, field, 'has both "gain" and "level"', "Give one of the two: level is in decibels beside the level that the sound has")
    if about is not None and "kind" not in about or "wav" in spec:
        what = "a WAV" if "wav" in spec else f'"{spec["sound"]}"'
        for key in sorted({"seconds", "material", "seed", *SHAPE_KEYS} & set(spec)):
            more = "fills it to its until" if "bed" in spec else 'has its own length, and "until" cuts it'
            report.add(file, f"{field}.{key}", f"{what} does not have it", f"Remove it. {what} {more}" if key == "seconds" else f"Remove it, or use another sound: {', '.join(name for name, other in SOUND_EFFECTS.items() if 'kind' in other)}")
        return
    if about is None:
        return
    if "material" in spec and spec["material"] in MATERIALS and spec["material"] not in about.get("materials", ()):
        report.add(file, f"{field}.material", f"\"{spec['sound']}\" is not made of {spec['material']}", f"Give one of: {', '.join(about['materials'])}" if "materials" in about else "Remove it: this sound has one material")
    if "seconds" in spec and about["lasts"] == "hit":
        report.add(file, f"{field}.seconds", f"\"{spec['sound']}\" has its own length", 'Remove it. "speed" makes it faster or slower, and "until" cuts it')
    if "seconds" in spec and "until" in spec:
        report.add(file, field, 'has both "seconds" and "until"', "Give one of the two: both set the length of the sound")
    if spec.get("bed") is True and about["lasts"] not in ("loop", "run"):
        report.add(file, f"{field}.bed", f"\"{spec['sound']}\" does not stay", f"A bed is one of: {', '.join(name for name, other in SOUND_EFFECTS.items() if other.get('lasts') in ('loop', 'run'))}. Or give a WAV")


def check_effect_anchor(spec, file, field, report):
    """Reject beat modifiers that would otherwise be ignored by an effect's time anchor."""
    if not isinstance(spec, dict):
        return
    for key in ("beat", "word", "edge", "last"):
        if key in spec and "scene" not in spec:
            report.add(file, f"{field}.{key}", 'needs "scene"', "Give a scene anchor, or remove this key")
    if "last" in spec and "word" not in spec:
        report.add(file, f"{field}.last", 'needs "word"', "Give a spoken word, or remove this key")
    if "word" in spec and "edge" in spec:
        report.add(file, field, 'has both "word" and "edge"', "Give one reference within the beat")


def check_film(given, root, looks, report, composed=False):
    """film.json: the particulars of one film. Every key has a default. `composed` is true beside a score.json."""
    file = "film.json"
    if not isinstance(given, dict):
        return report.add(file, "the file", "does not hold one object", 'Give an object, such as { "output": "My-Film" }')
    keys(given, {"entry", "output", "look", "voice", "check", "render", "before", "inputs", "env", "mix"}, file, "", report)
    entry = given.get("entry", "film.ts")
    if not isinstance(entry, str) or not entry or Path(entry).is_absolute() or ".." in Path(entry).parts:
        report.add(file, "entry", f"{shown(entry)} is not a file of the folder", 'Give the film file, such as "film.ts"')
    elif not (root / entry).is_file():
        report.add(file, "entry", f"{entry} is missing", 'Give the film file, such as "film.ts"')
    if "output" in given and not (isinstance(given["output"], str) and MOVIE_NAME.match(given["output"])):
        report.add(file, "output", f"{shown(given['output'])} is not a name for a movie", 'Give letters, digits, hyphens, dots and underscores, without a folder and without .mp4, such as "My-Film"')
    elif "output" in given and given["output"].endswith("-draft"):
        # The draft of a film has the name of the film and "-draft". With this name, the delivered movie would pass for a draft.
        report.add(file, "output", f"{shown(given['output'])} ends in \"-draft\", which is the name of the draft of a film", f"Give the name of the delivered movie, such as {shown(given['output'][:-6] or 'My-Film')}")
    if "look" in given and (not isinstance(given["look"], str) or (looks and given["look"] not in looks)):
        report.add(file, "look", f"{shown(given['look'])} is not a look", f"The looks are: {', '.join(looks) if looks else 'run vizmatic looks'}")
    voice = given.get("voice", {})
    if not isinstance(voice, dict):
        report.add(file, "voice", f"{shown(voice)} is not an object", 'Give { "name": "af_heart", "speed": 1.12 }')
    else:
        keys(voice, VOICE, file, "voice.", report)
        if "name" in voice and not (isinstance(voice["name"], str) and VOICE_NAME.match(voice["name"])):
            report.add(file, "voice.name", f"{shown(voice['name'])} is not a voice of the voice step", 'Give a Kokoro voice of American English: its name starts with "af_" or "am_", such as "af_heart"')
        if "speed" in voice and not (number(voice["speed"]) and 0.5 <= voice["speed"] <= 2):
            report.add(file, "voice.speed", f"{shown(voice['speed'])} is not a speed", "Give a number from 0.5 to 2, such as 1.12")
    if "check" in given and not (isinstance(given["check"], list) and all(isinstance(word, str) for word in given["check"])):
        report.add(file, "check", "is not a list of words", 'Give options of the check, such as ["--text-margin", "30"]')
    render = given.get("render", {})
    if not isinstance(render, dict):
        report.add(file, "render", f"{shown(render)} is not an object", 'Give { "workers": 6, "draftWorkers": 3 }')
    else:
        keys(render, {*RENDER, "jobs", "solids", "mostCost"}, file, "render.", report)
        if "jobs" in render and render["jobs"] != "auto" and not (whole(render["jobs"]) and render["jobs"] > 0):
            report.add(file, "render.jobs", f"{shown(render['jobs'])} is not a number of processes", 'Give "auto", or a whole number over 0, such as 4')
        if "solids" in render and render["solids"] not in ("cpu", "gpu"):
            report.add(file, "render.solids", f"{shown(render['solids'])} does not draw solids", 'Give "cpu" or "gpu", or leave it out')
        if "mostCost" in render and not (number(render["mostCost"]) and render["mostCost"] > 0):
            report.add(file, "render.mostCost", f"{shown(render['mostCost'])} is not a time of a frame", "Give the most seconds that a frame may take, such as 1.2")
        for key in RENDER:
            if key in render and not (whole(render[key]) and render[key] > 0):
                report.add(file, f"render.{key}", f"{shown(render[key])} is not a number of threads", "Give a whole number over 0")
    before = given.get("before", [])
    if not (isinstance(before, list) and all(isinstance(command, list) and command and all(isinstance(word, str) for word in command) for command in before)):
        report.add(file, "before", "is not a list of commands", 'Give each command as a list of words, such as [["uv", "run", "data/make_numbers.py"]]')
    # What the film reads in other folders, and the variables that it reads. A build with --changed compares them.
    for key, rule, what in (("inputs", lambda path: path and not Path(path).is_absolute(), 'paths from this folder, such as ["data", "../shared/logo.png"]'), ("env", VARIABLE.match, 'names of variables, such as ["NIGHT_SIZE"]')):
        if key in given and not (isinstance(given[key], list) and all(isinstance(word, str) and rule(word) for word in given[key])):
            report.add(file, key, f"is not a list of {'paths' if key == 'inputs' else 'names'}", f"Give {what}")
        elif key == "inputs":
            for path in given.get(key, []):
                if not ((root / path).is_file() or (root / path).is_dir()):
                    report.add(file, key, f"{shown(path)} is not there", f"Give {what}")
    check_mix(given.get("mix", {}), root, file, report, composed)


def check_effect_wav(value, root, file, field, report, hint='Give a mono WAV in the film folder, such as "assets/clock.wav"', made=True, generated=("audio", "dist", "stills", "node_modules", "narration.wav")):
    path = Path(value) if isinstance(value, str) else None
    if not path or path.is_absolute() or ".." in path.parts or path.suffix.lower() != ".wav":
        return report.add(file, field, f"{shown(value)} is not a relative WAV path", hint)
    source = root / path
    try:
        target = source.resolve().relative_to(root.resolve())
        if path.parts[0].lower() in generated or (target.parts and target.parts[0].lower() in generated):
            return report.add(file, field, f"{value} is in generated output or dependencies", hint)
        if not source.is_file() and (made or source.exists()):
            return report.add(file, field, f"{value} is missing or is not a file", hint)
        # An existing mix output can also point back to the source through a link.
        for output in ("narration.wav", "stills/mix-raw.wav", "stills/bed-only.wav", "stills/voice-only.wav"):
            destination = root / output
            if source.exists() and destination.is_file() and destination.samefile(source):
                return report.add(file, field, f"{value} is also the mix output {output}", hint)
    except (OSError, RuntimeError, ValueError):
        report.add(file, field, f"{value} does not resolve to a file inside the film folder", hint)


def check_music(music, mix, root, file, report, composed=False):
    """A score that the film brings, in place of the pad. Beside a score.json, the score step makes its WAV."""
    if not isinstance(music, dict):
        return report.add(file, "mix.music", f"{shown(music)} is not an object", 'Give { "wav": "assets/score.wav" }')
    keys(music, {"wav", *MUSIC}, file, "mix.music.", report)
    hint = 'Give a mono or stereo WAV in the film folder, such as "assets/score.wav"'
    if "wav" in music:
        # A score is composed to the times of the voice, so it does not have to be there before the voice is.
        if not (composed and music["wav"] == COMPOSED):
            check_effect_wav(music["wav"], root, file, "mix.music.wav", report, hint, made=False)
    elif not composed:
        report.add(file, "mix.music.wav", "is missing", hint)
    if "level" in music and music["level"] != "auto" and not (number(music["level"]) and music["level"] <= 0):
        report.add(file, "mix.music.level", f"{shown(music['level'])} is not a level", f'Give decibels under the voice, 0 or less, such as {MUSIC["level"]:g}, or "auto" for the level that brings each scene inside the target')
    for key, most in (("carve", 24), ("duck", 24)):
        if key in music and not (number(music[key]) and 0 <= music[key] <= most):
            report.add(file, f"mix.music.{key}", f"{shown(music[key])} is not a depth", f"Give decibels from 0 to {most}, such as {MUSIC[key]:g}")
    for key in ("attack", "release"):
        if key in music and not (number(music[key]) and 0.02 <= music[key] <= 5):
            report.add(file, f"mix.music.{key}", f"{shown(music[key])} is not a time", f"Give seconds from 0.02 to 5, such as {MUSIC[key]:g}")
    if "minPause" in music and not (number(music["minPause"]) and 0 <= music["minPause"] <= 30):
        report.add(file, "mix.music.minPause", f"{shown(music['minPause'])} is not a time", f"Give seconds of silence from 0 to 30, such as {MUSIC['minPause']:g}")
    # These shape the pad, and a film with music has none. A setting that does nothing would look like one that works.
    for key in ("seed", "levels", "swells"):
        if key in mix and composed:
            report.add(file, f"mix.{key}", "shapes the pad, and the score of score.json takes its place", f'Remove "{key}"' + (' here, and give it in score.json' if key == "seed" else ""))
        elif key in mix:
            report.add(file, f"mix.{key}", 'shapes the pad, and "music" takes its place', f'Remove "{key}", or remove "music"')


def check_target(target, file, report):
    """What the mix is measured against."""
    if not isinstance(target, dict):
        return report.add(file, "mix.target", f"{shown(target)} is not an object", 'Give { "under": [8, 12], "loudness": -14, "peak": -1.5 }, or a part of it')
    keys(target, {*TARGET, "loudness"}, file, "mix.target.", report)
    under = target.get("under", TARGET["under"])
    if not (isinstance(under, list) and len(under) == 2 and all(map(number, under)) and 0 <= under[0] and under[0] + 1 <= under[1] <= 40):
        report.add(file, "mix.target.under", f"{json.dumps(under)} is not a range", "Give how far the music may be under the voice in LU: the nearest and the farthest, from 0 to 40 and 1 or more apart, such as [8, 12]")
    if "loudness" in target and not (number(target["loudness"]) and -30 <= target["loudness"] <= -9):
        report.add(file, "mix.target.loudness", f"{shown(target['loudness'])} is not a loudness", "Give LUFS from -30 to -9, such as -14")
    if "peak" in target and not (number(target["peak"]) and -9 <= target["peak"] <= -0.1):
        report.add(file, "mix.target.peak", f"{shown(target['peak'])} is not a true peak", f"Give dBFS from -9 to -0.1, such as {TARGET['peak']:g}")


def check_mix(mix, root, file, report, composed=False):
    if not isinstance(mix, dict):
        return report.add(file, "mix", f"{shown(mix)} is not an object", 'Give { "seed": 7 }')
    keys(mix, {"seed", "levels", "swells", "chimes", "effects", "music", "polish", "loudness", "target"}, file, "mix.", report)
    if "polish" in mix and not isinstance(mix["polish"], bool):
        report.add(file, "mix.polish", f"{shown(mix['polish'])} is not true or false", "Give true for a voice with the chain of a studio")
    if "loudness" in mix and not (number(mix["loudness"]) and -30 <= mix["loudness"] <= -9):
        report.add(file, "mix.loudness", f"{shown(mix['loudness'])} is not a loudness", f"Give LUFS from -30 to -9, such as {LOUDNESS:g}")
    if "target" in mix:
        check_target(mix["target"], file, report)
    if "music" in mix or composed:
        check_music(mix.get("music", {}), mix, root, file, report, composed)
    if "chimes" in mix and "effects" in mix:
        report.add(file, "mix", 'has both "chimes" and "effects"', "Give only one of these lists")
    if "seed" in mix and not (whole(mix["seed"]) and mix["seed"] >= 0):
        report.add(file, "mix.seed", f"{shown(mix['seed'])} is not a seed", "Give a whole number, 0 or more, such as 7")
    levels = mix.get("levels", {})
    if not isinstance(levels, dict):
        report.add(file, "mix.levels", f"{shown(levels)} is not an object", 'Give { "under": -22, "pause": -15, "card": -10 }')
    else:
        keys(levels, LEVELS, file, "mix.levels.", report)
        for key in LEVELS:
            if key in levels and not (number(levels[key]) and levels[key] <= 0):
                report.add(file, f"mix.levels.{key}", f"{shown(levels[key])} is not a level", f"Give decibels under the voice, 0 or less, such as {LEVELS[key]:g}")
    for name, extra in (("swells", SWELL_KEYS - ANCHOR_KEYS), ("chimes", CHIME_KEYS - ANCHOR_KEYS), ("effects", EFFECT_KEYS - ANCHOR_KEYS)):
        entries = mix.get(name, [])
        if not isinstance(entries, list):
            report.add(file, f"mix.{name}", f"{shown(entries)} is not a list", "Give a list of times")
            continue
        for index, spec in enumerate(entries):
            field = f"mix.{name}[{index}]"
            check_anchor(spec, file, field, extra, report)
            if name == "effects" and isinstance(spec, dict):
                if ("sound" in spec) == ("wav" in spec):
                    report.add(file, field, "needs one effect source", 'Give either a "sound" name or a "wav" path')
                if "wav" in spec:
                    check_effect_wav(spec["wav"], root, file, f"{field}.wav", report)
                check_effect_anchor(spec, file, field, report)
                check_effect_sound(spec, file, field, report)
                if "until" in spec:
                    check_effect_anchor(spec["until"], file, f"{field}.until", report)


def check_script(written, report):
    """script.json: what the voice says, one entry for each scene and beat."""
    file = "script.json"
    if not isinstance(written, dict):
        return report.add(file, "the file", "does not hold one object", 'Give an object with "scenes"')
    if "title" in written:
        report.add(file, "title", "no step reads this key", "Remove it: the title of the film is in the film file, narrated({ title })")
    keys({key: 0 for key in written if key != "title"}, {"timeline", "scenes", "pronounce"}, file, "", report)
    check_timeline(written.get("timeline", {}), file, report)
    pronounce = written.get("pronounce", {})
    if not isinstance(pronounce, dict) or not all(isinstance(word, str) and word and isinstance(sub, str) and sub for word, sub in pronounce.items()):
        report.add(file, "pronounce", "is not a map from a word to its spoken form", 'Give an object such as { "800": "eight hundred" }')
        pronounce = {}
    scenes = written.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        return report.add(file, "scenes", "is missing or empty", "Give a list with one scene or more")
    seen = set()
    for index, scene in enumerate(scenes):
        check_scene(scene, f"scenes[{index}]", seen, file, report, pronounce)


def check_timeline(line, file, report):
    if not isinstance(line, dict):
        return report.add(file, "timeline", f"{shown(line)} is not an object", 'Give { "intro": 2.4, "pause": 0.6, "gap": 0.4, "tail": 0.5 }')
    if "lead" in line:
        report.add(file, "timeline.lead", 'this key has the name "pause" now', 'Rename it: "pause" is the silence between the title card and the first word, and "lead" is the time of the first word in timing.json')
    keys({key: 0 for key in line if key != "lead"}, TIMELINE, file, "timeline.", report)
    for key in TIMELINE:
        if key in line and not (number(line[key]) and line[key] >= 0):
            report.add(file, f"timeline.{key}", f"{shown(line[key])} is not a time", "Give seconds, 0 or more")


def plain(text):
    """The text without the phoneme notes of the voice engine: "[Toto](/tˈOtO/)" becomes "Toto"."""
    return re.sub(r"\[([^\]]+)\]\(/[^)]*/\)", r"\1", text)


def says(text, phrase):
    """How many times a text has the words of a phrase, one after another."""
    words, wanted = words_of(text), words_of(phrase)
    return sum(words[at:at + len(wanted)] == wanted for at in range(len(words) - len(wanted) + 1)) if wanted else 0


def check_cues(cues, beat, where, ids, pronounce, file, report):
    """The cues that a beat declares: a name for a moment of the voice, which a scene of the film uses."""
    example = '[{ "id": "result", "phrase": "one hundred and sixty times" }]'
    if not isinstance(cues, list):
        return report.add(file, f"{where}.cues", f"{shown(cues)} is not a list", f"Give a list of cues, such as {example}")
    for index, cue in enumerate(cues):
        at = f"{where}.cues[{index}]"
        if not isinstance(cue, dict):
            report.add(file, at, f"{shown(cue)} is not an object", f"Give an id and a phrase, such as {example}")
            continue
        keys(cue, {"id", "phrase", "data"}, file, f"{at}.", report)
        cue_id = cue.get("id")
        if not (isinstance(cue_id, str) and CUE_ID.match(cue_id)):
            report.add(file, f"{at}.id", "is missing" if "id" not in cue else f"{shown(cue_id)} is not an id", 'Give the name that a scene uses for the cue, with letters, digits, hyphens and underscores, such as "result"')
        elif cue_id in ids:
            report.add(file, f"{at}.id", f'"{cue_id}" is the id of two cues of the scene', "Give each cue of a scene its own id")
        else:
            ids.add(cue_id)
        phrase, say = cue.get("phrase"), beat.get("say")
        if not (isinstance(phrase, str) and words_of(phrase)):
            report.add(file, f"{at}.phrase", "is missing" if "phrase" not in cue else f"{shown(phrase)} has no word", "Give words of the beat that the voice says")
        elif isinstance(say, str):
            # The film finds a cue in the words that the voice says: the spoken form of the beat.
            said = plain(spoken(say, pronounce))
            times = says(said, phrase)
            heard = f', which the voice says as "{said}"' if said != say else ""
            if times == 0:
                report.add(file, f"{at}.phrase", f'the beat does not say "{phrase}"', f'Give words of the beat, one after another. The beat is "{say}"{heard}')
            elif times > 1:
                report.add(file, f"{at}.phrase", f'the beat says "{phrase}" {times} times', f'Give a longer phrase, which the beat says one time. The beat is "{say}"{heard}')


def check_scene(scene, field, seen, file, report, pronounce=None):
    if not isinstance(scene, dict):
        return report.add(file, field, f"{shown(scene)} is not an object", 'Give { "id": ..., "title": ..., "beats": [...] }')
    keys(scene, {"id", "title", "beats"}, file, f"{field}.", report)
    scene_id = scene.get("id")
    if not (isinstance(scene_id, str) and SCENE_ID.match(scene_id)):
        report.add(file, f"{field}.id", f"{shown(scene_id)} is not an id", 'Give letters, digits and hyphens, such as "the-answer": the id goes into the names of files')
    elif scene_id in seen:
        report.add(file, f"{field}.id", f'"{scene_id}" is the id of two scenes', "Give each scene its own id")
    else:
        seen.add(scene_id)
    if not (isinstance(scene.get("title"), str) and scene["title"]):
        report.add(file, f"{field}.title", "is missing" if "title" not in scene else f"{shown(scene['title'])} is not a title", 'Give the chapter title of the scene, such as "The slow page"')
    beats = scene.get("beats")
    if not isinstance(beats, list) or not beats:
        return report.add(file, f"{field}.beats", "is missing or empty", 'Give a list with one beat or more, such as [{ "say": "One sentence." }]')
    cue_ids = set()
    for index, beat in enumerate(beats):
        where = f"{field}.beats[{index}]"
        if not isinstance(beat, dict):
            report.add(file, where, f"{shown(beat)} is not an object", 'Give { "say": "One sentence." }')
            continue
        keys(beat, {"say", "hold", "cues"}, file, f"{where}.", report)
        if "cues" in beat:
            check_cues(beat["cues"], beat, where, cue_ids, pronounce or {}, file, report)
        if not (isinstance(beat.get("say"), str) and beat["say"].strip()):
            report.add(file, f"{where}.say", "is missing" if "say" not in beat else f"{shown(beat['say'])} is not a text", "Give the words that the voice says")
        if "hold" in beat and not (number(beat["hold"]) and beat["hold"] >= 0):
            report.add(file, f"{where}.hold", f"{shown(beat['hold'])} is not a time", "Give the silence after the beat in seconds, 0 or more")


def check_place(spec, file, field, scenes, pronounce, report):
    """Where a section starts or a moment is: a scene, a beat of it, and a word of the beat. Returns True when it is there."""
    example = 'Give a place, such as { "scene": "hook", "beat": 0 } or { "scene": "hook", "beat": 1, "word": "Project" }'
    if not isinstance(spec, dict):
        report.add(file, field, f"{shown(spec)} is not an object", example)
        return False
    before = len(report.lines)
    beats = scenes.get(spec.get("scene")) if isinstance(spec.get("scene"), str) else None
    if beats is None:
        report.add(file, f"{field}.scene", "is missing" if "scene" not in spec else f"the script has no scene {shown(spec['scene'])}", f"The scenes are: {', '.join(scenes)}")
        return False
    beat = spec.get("beat", 0)
    if not whole(beat) or not -len(beats) <= beat < len(beats):
        report.add(file, f"{field}.beat", f"the scene \"{spec['scene']}\" has {len(beats)} beats, and {shown(beat)} is not one of them", f"Give a place from 0 to {len(beats) - 1}, or a negative one that counts from the end")
        return False
    if "edge" in spec and spec["edge"] not in ("start", "end"):
        report.add(file, f"{field}.edge", f"{shown(spec['edge'])} is not an edge", 'Give "start" or "end"')
    said, word = plain(spoken(beats[beat]["say"], pronounce)), spec.get("word")
    if "last" in spec and ("word" not in spec or not isinstance(spec["last"], bool)):
        report.add(file, f"{field}.last", f"{shown(spec['last'])} is not true or false" if "word" in spec else 'needs "word"', "Give true for the last time that the beat says the word, or false for the first")
    elif "word" in spec:
        if not (isinstance(word, str) and words_of(word)):
            report.add(file, f"{field}.word", f"{shown(word)} has no word", f'Give a word or a phrase of the beat, which says: "{said}"')
        else:
            times = says(said, word)
            if times == 0:
                report.add(file, f"{field}.word", f'the beat {spec["scene"]}/{beat} does not say "{word}"', f'It says: "{said}"')
            elif "last" not in spec and times > 1:
                report.add(file, f"{field}.word", f'the beat {spec["scene"]}/{beat} says "{word}" {times} times', 'Add "last": true for the last time, or "last": false for the first. Or give a longer phrase')
    return len(report.lines) == before


def check_names(value, known, file, field, what, report):
    """A list of names from a catalog."""
    if not isinstance(value, list) or not all(isinstance(name, str) and name in known for name in value):
        wrong = [name for name in value if name not in known] if isinstance(value, list) else [value]
        report.add(file, field, f"{', '.join(shown(name) for name in wrong)} is not {what}", f"Give a list of: {', '.join(known)}")


def check_energy(value, file, field, report):
    part = lambda v: number(v) and 0 <= v <= 1
    if not (part(value) or (isinstance(value, list) and len(value) == 2 and all(part(v) for v in value))):
        report.add(file, field, f"{shown(value)} is not an energy", "Give a number from 0 to 1, or two for a section that grows or fades, such as [0.3, 0.8]")


def check_score(plan, written, report):
    """score.json: the plan of a score that the score step composes."""
    file = "score.json"
    if not isinstance(plan, dict):
        return report.add(file, "the file", "does not hold one object", 'Give an object, such as { "tempo": 100, "key": "D major", "mood": "wonder" }')
    keys(plan, SCORE_KEYS, file, "", report)
    if "tempo" in plan and not (number(plan["tempo"]) and 40 <= plan["tempo"] <= 200):
        report.add(file, "tempo", f"{shown(plan['tempo'])} is not a tempo", f"Give beats in one minute, from 40 to 200, such as {tempo.TEMPO:g}")
    if "meter" in plan and not (whole(plan["meter"]) and plan["meter"] in (3, 4)):
        report.add(file, "meter", f"{shown(plan['meter'])} beats in a bar cannot be composed", "Give 4, or 3 for a waltz")
    if "keep" in plan and not isinstance(plan["keep"], bool):
        report.add(file, "keep", f"{shown(plan['keep'])} is not true or false", "Give true for a film that keeps the score that it has, also when the tools change")
    if "maxWait" in plan and not (number(plan["maxWait"]) and 0 < plan["maxWait"] <= 10):
        report.add(file, "maxWait", f"{shown(plan['maxWait'])} is not a time", f"Give the most silence that may be added before a take, in seconds, such as {tempo.MAX_WAIT:g}")
    if "seed" in plan and not (whole(plan["seed"]) and plan["seed"] >= 0):
        report.add(file, "seed", f"{shown(plan['seed'])} is not a seed", "Give a whole number, 0 or more, such as 7")
    if "mood" in plan and plan["mood"] not in MOODS:
        report.add(file, "mood", f"{shown(plan['mood'])} is not a mood", f"The moods are: {', '.join(MOODS)}")
    key = None
    try:
        key = harmony.key_of(plan.get("key", tempo.KEY))
    except harmony.Wrong as error:
        report.add(file, "key", f"{shown(plan['key'])} {error.wrong}", error.allowed)
    scenes = {scene["id"]: scene["beats"] for scene in written["scenes"]}
    pronounce = written.get("pronounce", {})
    for name in ("sections", "moments"):
        if name in plan and not (isinstance(plan[name], list) and (plan[name] or name == "moments")):
            report.add(file, name, "is not a list" if not isinstance(plan[name], list) else "is empty", "Give a list of places" + (", or remove it: each scene is then a section" if name == "sections" else ""))
            continue
        for index, spec in enumerate(plan.get(name, [])):
            field = f"{name}[{index}]"
            if name == "moments" and isinstance(spec, dict) and "mark" in spec:
                check_score_mark(spec, file, field, scenes, {"accent"}, report)
                if "accent" in spec and spec["accent"] not in ACCENTS:
                    report.add(file, f"{field}.accent", f"{shown(spec['accent'])} is not an accent", f"The accents are: {', '.join(ACCENTS)}")
                continue
            check_place(spec, file, field, scenes, pronounce, report)
            if not isinstance(spec, dict):
                continue
            keys(spec, MOMENT_KEYS if name == "moments" else SECTION_KEYS, file, f"{field}.", report)
            if "grid" in spec and spec["grid"] not in ("beat", "bar", "none"):
                report.add(file, f"{field}.grid", f"{shown(spec['grid'])} is not a grid", 'Give "beat", "bar", or "none" to leave the silence before the take as it is')
            if "accent" in spec and spec["accent"] not in ACCENTS:
                report.add(file, f"{field}.accent", f"{shown(spec['accent'])} is not an accent", f"The accents are: {', '.join(ACCENTS)}")
            if name == "sections":
                check_section(spec, file, field, key, scenes, pronounce, report)


def check_score_mark(spec, file, field, scenes, extra, report):
    """A place of a plan that is a mark of the picture. The marks step says if a scene has it."""
    keys(spec, {"mark", "scene"} | extra, file, f"{field}.", report)
    if not (isinstance(spec["mark"], str) and CUE_ID.match(spec["mark"])):
        report.add(file, f"{field}.mark", f"{shown(spec['mark'])} is not a name", "Give the name of a mark of the picture, as c.mark('lands') gives it")
    if "scene" in spec and spec["scene"] not in scenes:
        report.add(file, f"{field}.scene", f"the script has no scene {shown(spec['scene'])}", f"The scenes are: {', '.join(scenes)}")


def check_gestures(spec, file, field, scenes, pronounce, report):
    """Where a section rests, where everything stops, and where everything hits: words of the voice, or marks of the picture."""
    example = 'Give a list of places, such as [{ "beat": 1, "word": "physics" }, { "mark": "lands" }]'
    for name, extra in GESTURES.items():
        if name not in spec:
            continue
        if not isinstance(spec[name], list):
            report.add(file, f"{field}.{name}", f"{shown(spec[name])} is not a list", example)
            continue
        for index, place in enumerate(spec[name]):
            where = f"{field}.{name}[{index}]"
            if not isinstance(place, dict):
                report.add(file, where, f"{shown(place)} is not a place", example)
                continue
            if "mark" in place:
                check_score_mark(place, file, where, scenes, extra, report)
            else:
                keys(place, PLACE_KEYS | extra, file, f"{where}.", report)
                # A word is in the scene of the section, and in its beat, when the place does not say.
                check_place({**({"scene": spec["scene"]} if "scene" in spec else {}), **({"beat": spec["beat"]} if "beat" in spec and "scene" not in place else {}), **{key: value for key, value in place.items() if key in PLACE_KEYS}}, file, where, scenes, pronounce, report)
            if "seconds" in place and not (number(place["seconds"]) and 0.2 <= place["seconds"] <= 12):
                report.add(file, f"{where}.seconds", f"{shown(place['seconds'])} is not a time", "Give seconds from 0.2 to 12")


def check_section(spec, file, field, key, scenes, pronounce, report):
    """What a section of a score plays."""
    check_gestures(spec, file, field, scenes, pronounce, report)
    if "arc" in spec and not isinstance(spec["arc"], bool):
        report.add(file, f"{field}.arc", f"{shown(spec['arc'])} is not true or false", "Give false for a section that keeps one level from its start to its end")
    if "until" in spec:
        check_place(spec["until"], file, f"{field}.until", scenes, pronounce, report)
        if isinstance(spec["until"], dict):
            keys(spec["until"], PLACE_KEYS, file, f"{field}.until.", report)
    if "mood" in spec and spec["mood"] not in MOODS:
        report.add(file, f"{field}.mood", f"{shown(spec['mood'])} is not a mood", f"The moods are: {', '.join(MOODS)}")
    if "energy" in spec:
        check_energy(spec["energy"], file, f"{field}.energy", report)
    if "bars" in spec and not (whole(spec["bars"]) and 1 <= spec["bars"] <= 8):
        report.add(file, f"{field}.bars", f"{shown(spec['bars'])} is not a length", "Give the bars for each chord, from 1 to 8")
    if "level" in spec and not (number(spec["level"]) and SECTION_LEVEL[0] <= spec["level"] <= SECTION_LEVEL[1]):
        report.add(file, f"{field}.level", f"{shown(spec['level'])} is not a level", f"Give decibels from {SECTION_LEVEL[0]:g} to {SECTION_LEVEL[1]:g} beside what the energy gives")
    for name in ("instruments", "add", "without"):
        if name in spec:
            check_names(spec[name], INSTRUMENTS, file, f"{field}.{name}", "an instrument", report)
    if "into" in spec and spec["into"] != "none":
        check_names(spec["into"] if isinstance(spec["into"], list) else [spec["into"]], LEAD_INS, file, f"{field}.into", "a way into a section", report)
    if "chords" in spec and key is not None:
        try:
            if not isinstance(spec["chords"], str) and not (isinstance(spec["chords"], list) and all(isinstance(name, str) for name in spec["chords"])):
                raise harmony.Wrong(f"{shown(spec['chords'])} is not a row of chords", 'Give a line such as "D A Bm G", a list, or the name of a progression')
            harmony.chords(spec["chords"], key)
        except harmony.Wrong as error:
            report.add(file, f"{field}.chords", error.wrong, error.allowed)


def voice_of(given):
    """The voice and its speed. The speed is a float, because the name of a take on disk has it as "1.12" or "1.0"."""
    merged = {**VOICE, **given.get("voice", {})}
    return {"name": merged["name"], "speed": float(merged["speed"])}


def spoken(text, pronounce):
    """The text as the voice engine gets it: each entry of the `pronounce` map replaces its word.
    A longer entry goes first, so that "2.0" is replaced before "2". A word inside a longer word or
    inside a number stays as it is."""
    for word, sub in sorted(pronounce.items(), key=lambda entry: -len(entry[0])):
        text = re.sub(rf"(?<![\w.,]){re.escape(word)}(?![\w]|[.,]\d)", sub, text)
    return text


def outline(written, voice):
    """What the voice is made from: the times of the film, and the text and the hold of each beat. It is
    all of timing.json but the measured lengths and the word times.

    In timing.json, `lead` is the time of the first word: the title card and the pause after it. The film
    and the sound mix both count from the start of the movie, so they need this one number."""
    line = {**TIMELINE, **written.get("timeline", {})}
    pronounce = written.get("pronounce", {})
    header = {"voice": voice["name"], "speed": voice["speed"], "intro": line["intro"], "lead": line["intro"] + line["pause"], "gap": line["gap"], "tail": line["tail"]}
    scenes = [{
        "id": scene["id"], "title": scene["title"],
        # A beat that declares cues has them here. A beat with none has no key, so the fingerprint of a script without cues is as it was.
        "beats": [{"say": beat["say"], "text": spoken(beat["say"], pronounce), "hold": beat.get("hold", HOLD), **({"cues": beat["cues"]} if beat.get("cues") else {})} for beat in scene["beats"]],
    } for scene in written["scenes"]]
    return header, scenes


def fingerprint(header, scenes):
    """A short name for what the voice was made from. The voice step stores it in timing.json."""
    return hashlib.sha1(json.dumps([header, scenes], sort_keys=True).encode()).hexdigest()[:16]


def cue_record(beat):
    """Compare the JSON types in cue data. Python otherwise treats false as equal to zero."""
    return json.dumps(beat.get("cues", []), sort_keys=True)


def changes(header, scenes, measured):
    """What the script and film.json say now that the timing does not have. An empty list: the timing is current."""
    # The silence that a plan of a score adds is in the timing only. The script has the silence of the author.
    silent = lambda given, own: number(given.get(own)) and round(given[own] - given.get("wait", 0), 6)
    found = [f"{key} ({header[key]} now, {measured.get(key)} in the timing)" for key in header
             if (silent(measured, key) != round(header[key], 6) if key == "lead" else measured.get(key) != header[key])]
    old = {scene.get("id"): scene for scene in measured.get("scenes", []) if isinstance(scene, dict)}
    if [scene["id"] for scene in scenes] != list(old):
        found.append(f"the scenes ({', '.join(scene['id'] for scene in scenes)} now, {', '.join(map(str, old)) or 'none'} in the timing)")
    for scene in scenes:
        before = old.get(scene["id"])
        if before is None:
            continue
        if before.get("title") != scene["title"]:
            found.append(f"{scene['id']} (the title)")
        takes = before.get("beats", [])
        if len(takes) != len(scene["beats"]):
            found.append(f"{scene['id']} ({len(scene['beats'])} beats now, {len(takes)} in the timing)")
            continue
        for index, (beat, take) in enumerate(zip(scene["beats"], takes)):
            what = [name for key, name in (("say", "the text"), ("text", "the spoken form")) if take.get(key) != beat.get(key)]
            if silent(take, "hold") != round(beat["hold"], 6):
                what.append("the hold")
            if cue_record(take) != cue_record(beat):
                what.append("the cues")
            if what:
                # A change of the text is also a change of its spoken form, and one name is enough.
                found.append(f"{scene['id']}/{index} ({' and '.join(name for name in what if not (name == 'the spoken form' and 'the text' in what))})")
    return found


def timing_defect(measured):
    """The first thing that makes a timing unusable, as its field and what is wrong, or None. A tool writes
    this file, so the remedy is always to make it again, and one line is enough."""
    if not isinstance(measured, dict):
        return "the file", "does not hold one object"
    for key in ("lead", "gap", "tail"):
        if not (number(measured.get(key)) and measured[key] >= 0):
            return key, "is missing" if key not in measured else f"{shown(measured[key])} is not a time"
    if "wait" in measured and not (number(measured["wait"]) and 0 <= measured["wait"] <= measured["lead"]):
        return "wait", f"{shown(measured['wait'])} is not a part of the lead"
    if "intro" in measured and not (number(measured["intro"]) and measured["intro"] >= 0):
        return "intro", f"{shown(measured['intro'])} is not a time"
    scenes = measured.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        return "scenes", "is missing or empty"
    ended = None
    for at, scene in enumerate(scenes):
        if not isinstance(scene, dict):
            return f"scenes[{at}]", "is not an object"
        if not isinstance(scene.get("id"), str):
            return f"scenes[{at}].id", "is missing"
        if "start" in scene and not (number(scene["start"]) and scene["start"] >= 0):
            return f"scenes[{at}].start", f"{shown(scene['start'])} is not a time"
        # A scene with a start of its own starts when the scene before it has ended, as in the film.
        if "start" in scene and ended is not None and scene["start"] < ended - 1e-6:
            return f"scenes[{at}].start", f"{shown(scene['start'])} is before the end of the scene before it, at {round(ended, 3)} s"
        now = scene["start"] if "start" in scene else measured["lead"] if ended is None else ended + measured["gap"]
        if at == 0 and now < measured.get("intro", 0):
            return "scenes[0].start" if "start" in scene else "lead", "starts the voice before the title card ends"
        beats = scene.get("beats")
        if not isinstance(beats, list) or not beats:
            return f"scenes[{at}].beats", "is missing or empty"
        for index, beat in enumerate(beats):
            where = f"scenes[{at}].beats[{index}]"
            if not isinstance(beat, dict):
                return where, "is not an object"
            if not isinstance(beat.get("say"), str):
                return f"{where}.say", "is missing"
            if not (number(beat.get("duration")) and beat["duration"] > 0):
                return f"{where}.duration", "is missing" if "duration" not in beat else f"{shown(beat['duration'])} is not a length"
            if not (number(beat.get("hold")) and beat["hold"] >= 0):
                return f"{where}.hold", "is missing" if "hold" not in beat else f"{shown(beat['hold'])} is not a time"
            if "wait" in beat and not (number(beat["wait"]) and 0 <= beat["wait"] <= beat["hold"]):
                return f"{where}.wait", f"{shown(beat['wait'])} is not a part of the hold"
            words = beat.get("words")
            if not isinstance(words, list) or not all(isinstance(word, dict) and isinstance(word.get("text"), str) and number(word.get("start")) and number(word.get("end")) for word in words):
                return f"{where}.words", "is not a list of words with their times"
            for i, word in enumerate(words):
                if word["start"] < 0:
                    return f"{where}.words[{i}].start", "is before the start of the beat"
                if not word["start"] <= word["end"] <= beat["duration"] + 0.001:
                    return f"{where}.words[{i}].end", "is outside the word or past the end of the beat"
                if i and word["start"] < words[i - 1]["start"]:
                    return f"{where}.words[{i}].start", "precedes the previous word's start"
                if i and word["end"] < words[i - 1]["end"]:
                    return f"{where}.words[{i}].end", "precedes the previous word's end"
            cues = beat.get("cues", [])
            if not isinstance(cues, list):
                return f"{where}.cues", "is not a list"
            if cues:
                timed = " ".join(word["text"] for word in words)
                for i, cue in enumerate(cues):
                    field = f"{where}.cues[{i}].phrase"
                    phrase = cue.get("phrase") if isinstance(cue, dict) else None
                    if not isinstance(phrase, str) or not words_of(phrase):
                        return field, "has no words"
                    count = says(timed, phrase)
                    if count != 1:
                        return field, f"{shown(phrase)} matches the timed words {count} times (expected once)"
            now += beat["duration"] + beat["hold"]
        ended = now
    return None


def usable_timing(root):
    """timing.json when it is there and whole, or None. For a step that can do its work without it."""
    path = root / "timing.json"
    try:
        measured = json.loads(path.read_text()) if path.exists() else None
    except json.JSONDecodeError:
        return None
    return measured if measured is not None and timing_defect(measured) is None else None


def missing_takes(root, measured):
    """The takes that the timing names and the disk does not have, or has with no sound: the beat, the file, and which of the two."""
    found = []
    for scene in measured["scenes"]:
        for index, take in enumerate(scene["beats"]):
            wav = take.get("wav")
            path = root / "audio" / wav if isinstance(wav, str) and Path(wav).name == wav else None
            if path is None or not path.is_file():
                found.append((f"{scene['id']}/{index}", wav, "is missing"))
            elif path.stat().st_size <= EMPTY_WAV:
                found.append((f"{scene['id']}/{index}", wav, "is empty"))
    return found


def beat_state(written, voice, measured, plan):
    """The silence of a timing against the plan of its score: what is wrong, and the step that corrects it. A timing that
    follows its script is not enough when words must land on a beat."""
    header, scenes = outline(written, voice)
    if tempo.on_the_beat(header, scenes, measured, plan):
        return None
    if plan is None:
        return "has the silence of a score.json, and there is none now", "draft" if measured.get("draft") else "voice"
    return "does not have the beat of score.json, which changed after it", "score"


def timing_state(root, written, voice, needs_takes, plan=None, off_beat=False):
    """timing.json against the script and the plan of the score. Returns the timing, or None, and what is wrong with it: the field, what
    is wrong, and the step that corrects it. A script that changed after the voice was made must not pass in silence."""
    path = root / "timing.json"
    if not path.exists():
        return None, [("the file", "is missing", "voice")]
    try:
        measured = json.loads(path.read_text())
    except json.JSONDecodeError as error:
        return None, [(f"line {error.lineno}", f"is not valid JSON ({error.msg})", "voice")]
    maker = "draft" if isinstance(measured, dict) and measured.get("draft") else "voice"
    defect = timing_defect(measured)
    if defect:
        return None, [(defect[0], f"{defect[1]}, so the file is not a timing", maker)]
    found = changes(*outline(written, voice), measured)
    if found:
        return measured, [("the script", f"changed after the {maker} was made: {', '.join(found)}", maker)]
    off = None if off_beat else beat_state(written, voice, measured, plan)
    if off:
        return measured, [("the beat", *off)]
    if needs_takes and measured.get("draft"):
        return measured, [("the file", "is a draft: its times are estimates, and there is no voice", "voice")]
    if needs_takes:
        return measured, [(beat, f"the take audio/{wav} {what}", "voice") for beat, wav, what in missing_takes(root, measured)]
    return measured, []


def check_timing(root, written, voice, needs_takes, folder, report, plan=None, off_beat=False):
    """timing.json for a step that reads it: every problem is one line that names the file and the step to run."""
    measured, wrong = timing_state(root, written, voice, needs_takes, plan, off_beat)
    for field, what, step in wrong:
        lead = f"Run the {step} step first" if what == "is missing" or what.startswith("is a draft") else "Run"
        report.add("timing.json", field, what, f"{lead}: vizmatic narrated {step} {folder}")
    return measured


def check_starts(root, report):
    """A timing whose scenes have starts of their own is laid out by another tool. A plan moves each take after the one
    before it, so it cannot put such a timing on its beat."""
    measured = usable_timing(root)
    for at, scene in enumerate(measured["scenes"] if measured else []):
        if "start" in scene:
            return report.add("timing.json", f"scenes[{at}].start", "is a start of its own, and score.json puts the takes on the beat one after another", 'Remove "start" from the scenes, or remove score.json and give the WAV of a score in mix.music of film.json')


def check_beat(written, voice, measured, report, plan):
    """The moments of a plan on the times of the voice: each one that cannot be where the plan wants it is one line."""
    score = tempo.align(tempo.authored(*outline(written, voice), measured), plan)
    for field, wrong, allowed in score.problems:
        report.add("score.json", field, wrong, allowed)


def voice_state(root, written, voice, plan=None):
    """For a build: is timing.json the measured voice of this script, with every take on the disk? Returns the
    answer, and one sentence that says why. A timing that is off the beat of its plan is the work of the score step."""
    # A silence of a plan that is gone is a new voice. With a plan, the score step moves the silence.
    measured, wrong = timing_state(root, written, voice, True, plan, off_beat=plan is not None)
    if not wrong:
        takes = sum(len(scene["beats"]) for scene in measured["scenes"])
        return True, f"timing.json is the voice of this script, and its {takes} takes are on the disk"
    field, what, _ = wrong[0]
    if field == "the script":
        return False, f"the script {what}"
    if field in ("the file", "the beat"):
        return False, f"timing.json {what}"
    if measured is None:
        return False, f"timing.json is not whole: {field} {what}"
    return False, f"{len(wrong)} takes of timing.json are missing or empty on the disk"


def problems(root, step, looks=None, folder="."):
    """Check the files of the film for one step. Returns the lines of the problems, and what was read."""
    report = Report()
    needs = STEPS[step]
    given = read(root / "film.json", report) if (root / "film.json").exists() else {}
    if given is not None:
        check_film(given, root, looks, report, (root / "score.json").exists())
    written = read(root / "script.json", report, "It holds what the voice says, one entry for each scene and beat")
    if written is not None:
        check_script(written, report)
    plan = read(root / "score.json", report) if (root / "score.json").exists() else None
    if not report.lines and plan is not None:
        check_score(plan, written, report)
        check_starts(root, report)
    if step == "score" and plan is None and not report.lines:
        report.add("score.json", "the file", "is missing", 'It holds the plan of the score, such as { "tempo": 100, "key": "D major", "mood": "wonder" }')
    measured = None
    # The timing is compared with files that are right. With a problem above, the comparison has no meaning.
    if not report.lines and (needs.get("timing") or needs.get("takes")):
        measured = check_timing(root, written, voice_of(given), bool(needs.get("takes")), folder, report, plan, bool(needs.get("offBeat")))
        if needs.get("compose") and not report.lines:
            check_beat(written, voice_of(given), measured, report, plan)
    for program in needs.get("programs", []):
        if shutil.which(program) is None:
            report.add("this machine", program, "is not installed", f"The {step} step needs it. It comes with FFmpeg")
    return report.lines, given, written, measured, plan
