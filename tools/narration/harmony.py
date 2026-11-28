"""The harmony of a score: keys, chords, named progressions, and voices that move by small steps.

A note is a number, as in MIDI: 60 is middle C, and 12 is an octave. This module has no dependency, so the
checks of a film can read the chords of a plan with it."""
import functools
import itertools
import re

LETTERS = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
NAMES = ("C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B")
MAJOR, MINOR = (0, 2, 4, 5, 7, 9, 11), (0, 2, 3, 5, 7, 8, 10)
# The notes of each kind of chord, in half steps over its root. The first three are the ones that a chord needs most.
KINDS = {
    "": (0, 4, 7), "m": (0, 3, 7), "5": (0, 7), "dim": (0, 3, 6), "aug": (0, 4, 8), "sus2": (0, 2, 7), "sus4": (0, 5, 7), "sus": (0, 5, 7),
    "6": (0, 4, 7, 9), "m6": (0, 3, 7, 9), "7": (0, 4, 10, 7), "maj7": (0, 4, 11, 7), "m7": (0, 3, 10, 7), "dim7": (0, 3, 6, 9), "m7b5": (0, 3, 6, 10),
    "7sus4": (0, 5, 10, 7), "add9": (0, 4, 7, 2), "madd9": (0, 3, 7, 2), "9": (0, 4, 10, 2, 7), "maj9": (0, 4, 11, 2, 7), "m9": (0, 3, 10, 2, 7),
}
NUMERALS = {"i": 0, "ii": 1, "iii": 2, "iv": 3, "v": 4, "vi": 5, "vii": 6}
# A progression by name, in a major key and in a minor key.
PROGRESSIONS = {
    "anthem": ("I V vi IV", "i VI III VII"),
    "epic": ("vi IV I V", "i VI III VII"),
    "hope": ("IV I V vi", "VI III VII i"),
    "rise": ("IV V vi V", "VI VII i VII"),
    "ballad": ("I vi IV V", "i VI iv VII"),
    "drift": ("Iadd9 IVmaj7 vi7 IVmaj7", "i7 VImaj7 iv7 VImaj7"),
    "open": ("IVmaj7 Iadd9 Vsus4 vi7", "VImaj7 IIIadd9 VII i7"),
    "lament": ("vi V IV iii", "i VII VI v"),
    "shadow": ("vi vi IVmaj7 iii", "i i VImaj7 v"),
    "vow": ("Iadd9 vi7 IVmaj7 Vsus4", "i7 VImaj7 III VII"),
}
CHORD = re.compile(r"([A-G])([#b]?)([A-Za-z0-9]*)(?:/([A-G])([#b]?))?\Z")
NUMERAL = re.compile(r"([#b]?)(VII|VI|IV|V|III|II|I|vii|vi|iv|v|iii|ii|i)(maj7|maj9|m7b5|dim7|dim|aug|add9|sus2|sus4|sus|7sus4|7|9|6)?\Z")
KEY = re.compile(r"([A-G])([#b]?)\s*((?i:major|minor|maj|min)|m)?\Z")


class Wrong(ValueError):
    """A key or a chord that cannot be read: what is wrong, and what can be read."""

    @property
    def wrong(self):
        return self.args[0]

    @property
    def allowed(self):
        return self.args[1]


def hz(note):
    return 440.0 * 2 ** ((note - 69) / 12)


def pitch(letter, sign):
    return (LETTERS[letter] + (sign == "#") - (sign == "b")) % 12


def key_of(text):
    """A key as its first note and its scale: "D major", "F# minor", "Bb"."""
    found = KEY.match(text.strip()) if isinstance(text, str) else None
    if not found:
        raise Wrong("is not a key", 'Give a note and its mode, such as "D major" or "F# minor"')
    return pitch(found[1], found[2]), MINOR if (found[3] or "").lower() in ("minor", "min", "m") else MAJOR


class Chord:
    """A chord: its name, its root, its notes in half steps over the root, and its bass. Notes are from 0 to 11."""

    def __init__(self, name, root, kind, bass=None):
        self.name, self.root, self.kind = name, root, kind
        self.notes = tuple((root + step) % 12 for step in KINDS[kind])
        # The fifth of this chord, which a bass can play. It is not always a perfect one.
        self.fifth = next(((root + step) % 12 for step in (7, 6, 8) if step in KINDS[kind]), root)
        self.bass = root if bass is None else bass
        # The notes in their order from the root up, for a run and for a tune.
        self.ladder = sorted((note - root) % 12 for note in self.notes)

    def __repr__(self):
        return self.name


def chord(text, key=None):
    """A chord by its name, such as F#m7, Gmaj7, Dadd9, Asus4 and D/F#, or by its place in a key, such as vi and IVmaj7."""
    found = CHORD.match(text)
    if found and found[3] in KINDS:
        return Chord(text, pitch(found[1], found[2]), found[3], pitch(found[4], found[5]) if found[4] else None)
    found = NUMERAL.match(text)
    if found and key is not None:
        tonic, scale = key
        kind = (found[3] or "")
        if found[2].islower():
            kind = {"": "m", "7": "m7", "9": "m9", "6": "m6", "add9": "madd9", "maj7": "m7", "maj9": "m9"}.get(kind, kind)
        root = (tonic + scale[NUMERALS[found[2].lower()]] + (found[1] == "#") - (found[1] == "b")) % 12
        return Chord(NAMES[root] + kind, root, kind)
    raise Wrong(f'"{text}" is not a chord', f'Give names such as D, F#m7, Gmaj7, Dadd9, Asus4 and D/F#, numerals such as vi and IVmaj7, or a progression: {", ".join(PROGRESSIONS)}')


def chords(given, key):
    """The chords of a section: a list, a line of names or numerals with spaces, or the name of a progression."""
    if isinstance(given, str) and given in PROGRESSIONS:
        given = PROGRESSIONS[given][key[1] is MINOR]
    names = given.split() if isinstance(given, str) else given
    if not names:
        raise Wrong("has no chord", f"Give chords such as \"D A Bm G\", or a progression: {', '.join(PROGRESSIONS)}")
    return [chord(name, key) for name in names]


def key_for(rows):
    """The key of a plan that names chords and no key: the one that has most of their notes, and then the one whose home
    chord they start on or end on. Returns its name, or None when no chord has a name of its own."""
    named = [[chord(name) for name in row if CHORD.match(name)] for row in rows]
    named = [row for row in named if row]
    if not named:
        return None
    best = None
    for tonic, (mode, scale, third) in itertools.product(range(12), (("major", MAJOR, 4), ("minor", MINOR, 3))):
        notes = {(tonic + step) % 12 for step in scale}
        home = lambda now: now.root == tonic and (tonic + third) % 12 in now.notes
        score = sum(note in notes for row in named for now in row for note in now.notes) + sum(1.5 * home(row[0]) + home(row[-1]) for row in named)
        if best is None or score > best[0]:
            best = score, f"{NAMES[tonic]} {mode}"
    return best[1]


def near(note, target):
    """The note of a kind, from 0 to 11, that is nearest to a target note."""
    return target + (note - target + 6) % 12 - 6


@functools.lru_cache(maxsize=4096)
def _voicings(notes, low, high, count):
    """Every way to put `count` voices on the notes of a chord between two limits."""
    wanted = set(notes[:3])
    pool = [p for p in range(low, high + 1) if p % 12 in notes]
    out = []
    for voicing in itertools.combinations(pool, count):
        gaps = [b - a for a, b in zip(voicing, voicing[1:])]
        # No cluster low down, no hole in the middle, and each note that makes the chord what it is.
        if any(gap > 12 or (gap < 3 and a < 62) or (gap < 5 and a < 52) for gap, a in zip(gaps, voicing)):
            continue
        # A half step at the top of a chord is what a listener hears first.
        if gaps and gaps[-1] == 1:
            continue
        if not wanted <= {p % 12 for p in voicing}:
            continue
        out.append(voicing)
    return out


def voicing(now, before, low, high, count):
    """The voices of a chord that move least from the voices before. A note that two chords share stays."""
    notes = now.notes if len(now.notes) >= 3 else now.notes + now.notes[:1]
    options = _voicings(notes, low, high, count) or _voicings(notes, low - 5, high + 5, count) or [tuple(sorted(near(notes[k % len(notes)], (low + high) // 2) + 12 * (k // len(notes)) for k in range(count)))]
    middle = (low + high) / 2

    def cost(option):
        # A root or a fifth that two voices share is better than a third that two voices share.
        doubled = sum(1 for p in option if p % 12 == notes[1]) - 1
        spread = abs(sum(option) / len(option) - middle) * 0.35 + max(0, doubled) * 1.5
        # Two voices a half step apart rub against each other for as long as they hold.
        spread += 8 * sum(b - a == 1 for a, b in zip(option, option[1:]))
        if before is None or len(before) != len(option):
            return spread
        moved = sum(abs(a - b) for a, b in zip(option, before))
        leap = max(abs(a - b) for a, b in zip(option, before))
        # The top voice is what a listener follows.
        return moved + max(0, leap - 4) * 2 + abs(option[-1] - before[-1]) * 0.6 + spread * 0.5

    return min(options, key=lambda option: (cost(option), option))

