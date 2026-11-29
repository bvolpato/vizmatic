"""Compose a score: from a plan on the beats of a narration to the notes of each instrument.

Nothing here makes a sound. A note has a part, a time, a length, a pitch and a level, and desk.py plays it. The same
plan, timing and seed give the same notes. A part draws its chances from the seed, its section and its name, so a
change of one section does not change the chances of the others.

The rule for the voice: the parts that stay (pad, bass, drums) keep one level in a section, so nothing swells between
two sentences. What moves in the range of a voice (a tune, a run, a bright layer) plays only in a pause that is long
enough to hear it, and what plays on under the voice plays softer and darker."""
import random
import re
from dataclasses import dataclass, field

import forms
import harmony
import tempo
from harmony import near

PAUSE = 2.0   # Seconds from word to word. A shorter pause is a breath between two sentences, and it is a part of the speech.


@dataclass(frozen=True)
class Mood:
    """What a mood plays. `enters` is the energy from which each instrument plays."""
    energy: float
    enters: dict
    chords: tuple          # Progressions for a major key. A minor key has the second list.
    minor: tuple
    seconds: float         # About how long a chord stays.
    answer: str            # What plays in a long pause.
    accent: str            # How a moment sounds.
    darker: float = 0.0    # Less light in what stays.
    like: str = ""         # The mood whose rhythms and voicings it takes, where it has none of its own.
    lights: bool = False   # Small bells play over the chords.


MOODS = {
    "calm": Mood(0.3, {"pad": 0, "keys": 0, "sub": 0.25, "pluck": 0.48, "strings": 0.5, "shaker": 0.55, "kick": 0.65, "snap": 0.75, "choir": 0.8, "bells": 0},
                 ("drift", "I iii7 IVmaj7 Vsus4", "vi7 IVmaj7 Iadd9 iii7"), ("drift", "i7 VII VImaj7 III", "VImaj7 III VII i7"), 4.0, "keys", "bell", 0.1),
    "intimate": Mood(0.25, {"keys": 0, "pad": 0, "sub": 0.3, "strings": 0.4, "snap": 0.7, "shaker": 0.8, "kick": 0.85, "bells": 0.2},
                     ("vow", "IVmaj7 I vi7 V", "I V vi7 IVmaj7"), ("vow", "i VI III VII", "iv7 i VImaj7 VII"), 3.6, "keys", "bell", 0.15),
    "wonder": Mood(0.45, {"pad": 0, "pluck": 0.18, "bells": 0.1, "sub": 0.28, "choir": 0.42, "keys": 0.46, "strings": 0.5, "kick": 0.6, "shaker": 0.6, "snap": 0.7, "taiko": 0.8, "hats": 0.8, "lead": 0.75},
                   ("open", "Iadd9 iii7 IVmaj7 V", "vi7 IVmaj7 Iadd9 V", "IVmaj7 V vi7 Iadd9"), ("open", "VImaj7 VII i7 IIIadd9", "i7 III VImaj7 VII"), 3.2, "bells", "bell"),
    "tense": Mood(0.4, {"drone": 0, "air": 0.1, "kick": 0.12, "tick": 0.34, "bass": 0.5, "spiccato": 0.56, "taiko": 0.45, "toms": 0.6, "strings": 0.6, "hats": 0.7, "horns": 0.8},
                  ("shadow", "vi iii IV vi", "vi IV ii iii"), ("shadow", "i v VI iv", "i VI iv v"), 4.0, "drone", "taiko", 0.25),
    "drive": Mood(0.6, {"pluck": 0, "pad": 0.1, "bass": 0.15, "kick": 0.2, "hats": 0.35, "clap": 0.35, "spiccato": 0.5, "shaker": 0.5, "strings": 0.65, "toms": 0.7, "horns": 0.85, "lead": 0.75},
                  ("epic", "I V vi IV", "vi V IV V"), ("epic", "i III VII VI", "i VII VI VII"), 2.4, "pluck", "hit"),
    "triumph": Mood(0.9, {"pad": 0, "strings": 0, "sub": 0, "bells": 0, "bass": 0.2, "pluck": 0.25, "kick": 0.3, "choir": 0.4, "clap": 0.45, "taiko": 0.45, "hats": 0.5, "horns": 0.5, "shaker": 0.6, "lead": 0.6, "toms": 0.7},
                    ("anthem", "I IV vi V", "IV V vi I"), ("rise", "VI III VII i", "VI VII i III"), 2.4, "lead", "impact"),
    "mystery": Mood(0.3, {"drone": 0, "air": 0.1, "pad": 0.12, "bells": 0.1, "pizz": 0.22, "shimmer": 0.3, "tick": 0.4, "solo": 0.35, "softkick": 0.5, "strings": 0.45, "choir": 0.6, "taiko": 0.7, "spiccato": 0.75},
                    ("vi bVII vi IV", "vi iii bVII IV", "shadow"), ("i bII i VI", "i IV i VI", "i v bII i"), 4.8, "bells", "bell", 0.15, "tense", True),
    "night": Mood(0.3, {"pad": 0, "keys": 0, "sub": 0.25, "shimmer": 0.25, "softkick": 0.35, "brush": 0.4, "solo": 0.5, "upright": 0.45, "snap": 0.6, "strings": 0.6, "pluck": 0.75},
                  ("IVmaj9 iii7 vi9 Imaj7", "Imaj9 vi9 IVmaj9 Vsus4", "vi9 IVmaj9"), ("i9 VImaj7 iv9 VII", "VImaj7 VII i9 III", "i9 iv9"), 4.8, "keys", "bell", 0.2, "calm"),
    "machine": Mood(0.5, {"pulse": 0, "tick": 0.08, "seq": 0.16, "sub": 0.1, "pad": 0.25, "kick": 0.32, "hats": 0.4, "ping": 0.45, "clap": 0.58, "toms": 0.7, "strings": 0.75, "choir": 0.85},
                    ("vi vi IV iii", "vi ii vi IV"), ("i i VI VII", "i v i VI", "i iv i VII"), 4.0, "seq", "hit", 0.2, "drive"),
    "chase": Mood(0.65, {"pulse": 0, "drone": 0.05, "spiccato": 0.12, "kick": 0.22, "taiko": 0.3, "hats": 0.36, "toms": 0.46, "strings": 0.5, "clap": 0.62, "horns": 0.66, "choir": 0.85},
                  ("vi IV ii iii", "vi bVII IV iii"), ("i VI iv v", "i bII i VII", "i VII VI v"), 2.4, "spiccato", "hit", 0.1, "drive"),
    "lab": Mood(0.4, {"pad": 0, "mallet": 0.1, "ping": 0.18, "pizz": 0.24, "sub": 0.2, "softkick": 0.36, "snap": 0.46, "shaker": 0.5, "pluck": 0.56, "bells": 0.45, "kick": 0.7, "strings": 0.72, "hats": 0.8},
                ("Imaj7 II Imaj7 vi7", "IVmaj7 V IVmaj7 iii7", "Iadd9 II vi7 IVmaj7"), ("i7 IV i7 VII", "i7 IV VImaj7 VII"), 3.2, "mallet", "bell", 0.0, "wonder", True),
    "heist": Mood(0.45, {"upright": 0, "snap": 0.1, "brush": 0.15, "keys": 0.2, "pizz": 0.35, "softkick": 0.3, "hats": 0.5, "tick": 0.45, "horns": 0.62, "bells": 0.7, "strings": 0.75, "kick": 0.8},
                  ("vi7 vi7 ii7 III7", "vi6 IV7 III7 vi6"), ("i7 i7 iv7 V7", "i6 VI7 V7 i6", "i7 bII7 i7 V7"), 2.4, "pizz", "snap", 0.1, "heist"),
    "launch": Mood(0.75, {"pad": 0, "sub": 0, "pulse": 0.15, "pluck": 0.2, "shimmer": 0.3, "strings": 0.32, "kick": 0.36, "toms": 0.5, "hats": 0.55, "clap": 0.6, "choir": 0.62, "horns": 0.6, "taiko": 0.7, "lead": 0.8, "shaker": 0.65},
                   ("IV V vi I", "I V vi IV", "vi IV I V"), ("VI VII i III", "i VI III VII"), 2.4, "pluck", "impact", 0.0, "drive", True),
    "heart": Mood(0.4, {"keys": 0, "pad": 0, "strings": 0.25, "solo": 0.3, "sub": 0.28, "shimmer": 0.45, "softkick": 0.5, "brush": 0.6, "choir": 0.6, "horns": 0.75, "taiko": 0.85, "lead": 0.8},
                  ("I V vi IV", "IV I V vi", "vow"), ("i VI III VII", "VI III VII i"), 3.2, "keys", "bell", 0.1, "intimate"),
}
PARTS = ("pad", "drone", "air", "shimmer", "strings", "spiccato", "choir", "horns", "lead", "solo", "keys", "pluck", "mallet", "pizz", "seq", "ping", "bells", "bass", "pulse", "upright", "sub", "kick", "softkick", "clap", "snap", "brush", "hats", "shaker", "toms", "taiko", "tick")
DRUMS = ("kick", "softkick", "clap", "snap", "brush", "hats", "shaker", "toms", "taiko", "tick")
EFFECTS = ("riser", "reverse", "impact", "drop", "down", "crash")
# What a sound that stays does not do in the break before a blow, so that the blow has silence to land in.
BREAKS = ("bass", "pulse", "upright", "pluck", "mallet", "pizz", "seq", "ping", "spiccato", "keys", "bells", "lead", "solo", *DRUMS)

# The tune of a film: four bars of (beat, length, step on the chord, step in the scale). A step on the chord counts
# its notes from the root: 0 is the root, 1 the third, 2 the fifth, 3 the root above. So one tune fits each progression.
TUNES = {
    4: [
        [[(0, 1.5, 1, 0), (1.5, 0.5, 2, 0), (2, 1, 2, 1), (3, 1, 2, 0)], [(0, 1.5, 2, 0), (1.5, 0.5, 1, 0), (2, 2, 1, 0)],
         [(0, 1.5, 1, 0), (1.5, 0.5, 2, 0), (2, 1, 3, 0), (3, 1, 2, 1)], [(0, 1, 3, 0), (1, 1, 2, 0), (2, 2, 1, 0)]],
        [[(0, 1, 0, 0), (1, 1, 2, 0), (2, 2, 3, 0)], [(0, 1.5, 3, -1), (1.5, 0.5, 2, 0), (2, 2, 2, 0)],
         [(0, 1, 0, 0), (1, 1, 2, 0), (2, 1.5, 4, 0), (3.5, 0.5, 3, 0)], [(0, 3, 2, 0)]],
        [[(0, 2, 2, 0), (2, 1, 1, 1), (3, 1, 1, 0)], [(0, 3, 1, 0), (3, 1, 2, 0)],
         [(0, 2, 3, 0), (2, 1, 2, 1), (3, 1, 2, 0)], [(0, 2, 1, 0), (2, 2, 2, 0)]],
        [[(0.5, 0.5, 0, 0), (1, 1, 1, 0), (2, 2, 2, 0)], [(0.5, 0.5, 1, 0), (1, 1, 2, 0), (2, 2, 3, 0)],
         [(0.5, 0.5, 2, 0), (1, 1, 3, 0), (2, 1, 4, 0), (3, 1, 3, 0)], [(0, 3.5, 2, 0)]],
    ],
    3: [
        [[(0, 2, 1, 0), (2, 1, 2, 0)], [(0, 2, 2, 1), (2, 1, 2, 0)], [(0, 1, 3, 0), (1, 1, 2, 0), (2, 1, 1, 0)], [(0, 3, 2, 0)]],
        [[(0, 1, 0, 0), (1, 1, 1, 0), (2, 1, 2, 0)], [(0, 2, 3, 0), (2, 1, 2, 0)], [(0, 1, 1, 0), (1, 1, 2, 0), (2, 1, 4, 0)], [(0, 3, 3, 0)]],
        [[(0, 2, 2, 0), (2, 0.5, 1, 1), (2.5, 0.5, 1, 0)], [(0, 3, 1, 0)], [(0, 2, 3, 0), (2, 0.5, 2, 1), (2.5, 0.5, 2, 0)], [(0, 3, 2, 0)]],
    ],
}
RUNS = [(0, 2, 1, 3, 2, 4, 3, 1), (0, 1, 2, 4, 3, 2, 1, 2), (0, 3, 1, 4, 2, 3, 1, 2), (0, 2, 4, 3, 1, 3, 2, 4), (2, 0, 3, 1, 4, 2, 3, 0), (4, 3, 2, 0, 1, 2, 3, 2), (0, 4, 2, 4, 1, 3, 2, 3)]
# Where a run rests, in one bar of sixteenths and in one of eighths.
RESTS = {1: ("xxxx", "xx.x", "x.xx", "x.x."), 4: ("x" * 16, "xxx.xxx.xxx.xxx.", "x.xxx.xxx.xxx.xx", "xxxx.xx.xxxx.xx.", "x..xx..xx.x.xxxx"), 2: ("x" * 8, "xx.xxx.x", "xxx.xxx.", "x.xxx.xx", "xxxx.xxx")}


# The small sounds of a rhythm. In a breath of a section they wait, and what carries it plays on.
THIN = ("hats", "openhat", "shaker", "snap", "tick", "brush")
# What a blow of a part keeps on a word, beside what it has in a pause: the music answers the voice.
SOFTER = {"keys": 0.58, "mallet": 0.58, "pizz": 0.65, "bells": 0.65, "pluck": 0.8, "kick": 0.76, "softkick": 0.7, "taiko": 0.72, "tick": 0.7, "upright": 0.75, "snap": 0.75, "spiccato": 0.85}
SWING = 0.66   # Where the second eighth of a beat is, for a band that swings.


@dataclass(frozen=True)
class Note:
    part: str
    at: float                # Seconds from the start of the film.
    seconds: float
    note: int = 0
    level: float = 1.0
    pan: float = 0.0
    force: float = 0.6       # How strong it is played: its color, and not its level.
    light: tuple = (0.3, 0.3)
    rise: float | None = None
    fall: float | None = None
    notes: tuple = ()        # The chord of a riser or of a reverse swell.


@dataclass
class Section:
    index: int
    label: str
    start: int               # In beats of the film.
    end: int                 # Where its music ends. The next section can start later, after a silence.
    mood: str
    energy: tuple            # At its start, and at its end.
    chosen: list             # Its chords, in their order.
    other: list              # The chords of its third time around, for a section that is long.
    size: int                # Beats for each chord.
    parts: dict              # Each part that can play, with the energy from which it plays.
    level: float             # Decibels that the author adds.
    lead_in: tuple           # What leads into it.
    given: dict
    slots: list = field(default_factory=list)  # (first beat, beats, chord)
    cut: float = 0.0         # Beats of silence at its end, before a blow.
    swell: bool = False      # The next section is stronger.
    blow: float = 0.0        # How strong its start is, from 0 to 1.
    home: object = None      # For the last section: the last chord, and the chord that leads to it.
    leads: object = None
    form: object = field(default_factory=forms.Form)  # How it grows, rests, stops and hits.

    @property
    def like(self):
        return MOODS[self.mood].like or self.mood

    def may(self, part):
        """The author has the last word on what plays. An open hat is a part of the hats."""
        part = "hats" if part == "openhat" else part
        if part in self.given.get("without", ()):
            return False
        return "instruments" not in self.given or part in self.given["instruments"] or part in self.given.get("add", ())

    def power(self, beat):
        a, b = self.energy
        return min(1.0, max(0.0, a + (b - a) * min(1.0, max(0.0, (beat - self.start) / max(1, self.end - self.start))) + self.form.drive(beat)))


class Speech:
    """Where the voice speaks. A pause that is shorter than `pause` is a part of the speech around it."""

    def __init__(self, beats, total, pause=PAUSE):
        self.total, self.phrases = total, []
        # A take whose words have no times is speech from its start to its end.
        spoken = [(beat.start + a, beat.start + b) for beat in beats for a, b in [(word["start"], word["end"]) for word in beat.take["words"]] or [(0.0, beat.take["duration"])]]
        for a, b in sorted(spoken):
            if self.phrases and a - self.phrases[-1][1] < pause:
                self.phrases[-1][1] = max(b, self.phrases[-1][1])
            else:
                self.phrases.append([a, b])
        self.sentences = sentences(beats)
        edges = [0.0, *(edge for a, b in self.phrases for edge in (a, b)), total]
        self.windows = [(a, b) for a, b in zip(edges[::2], edges[1::2]) if b - a > 0.6]

    def busy(self, at, seconds=0.0):
        """How much of a time is under the voice, from 0 to 1. A word covers a little more than its sound."""
        seconds = max(seconds, 0.05)
        return min(1.0, sum(max(0.0, min(at + seconds, b + 0.12) - max(at, a - 0.12)) for a, b in self.phrases) / seconds)


def sentences(beats):
    """The ends of the sentences: (when the last word ends, when the next word starts). The times of a voice have no
    punctuation, so the text says where a sentence ends, by the count of its words. A pause of a quarter of a second inside
    a take is one too."""
    out, last = [], None
    for beat in beats:
        words = beat.take["words"]
        if last is not None:
            out.append((last, beat.start + (words[0]["start"] if words else 0.0)))
        counts, total = set(), 0
        for part in re.split(r"(?<=[.?!])\s+", beat.take.get("text") or beat.take.get("say") or ""):
            total += len(tempo.words_of(part))
            counts.add(total)
        spoken = 0
        for word, after in zip(words, words[1:]):
            spoken += len(tempo.words_of(word["text"]))
            if spoken in counts or after["start"] - word["end"] > 0.25:
                out.append((beat.start + word["end"], beat.start + after["start"]))
        last = beat.start + words[-1]["end"] if words else beat.voice_end
    return out


def top(k, count=4):
    """How loud a hand plays a note of a chord. The highest one sings, and the others stand behind it."""
    return 1.45 if k == count - 1 else 0.72


class Misplaced(ValueError):
    """A place of a plan that is not in its section. The message says where it is."""


class Composer:
    def __init__(self, plan, sections, moments, speech, total, seed):
        self.beat, self.meter = 60.0 / plan["tempo"], plan["meter"]
        self.key, self.speech, self.total, self.seed = harmony.key_of(plan["key"]), speech, total, seed
        self.sections, self.moments = sections, moments
        self.notes = [[] for _ in sections]
        self.before, self.turns, self.sung = {}, {}, 0
        # The film has a tune, and a second one that comes after some pauses.
        self.tunes = random.Random(f"{seed}/tune").sample(TUNES[self.meter], 2)
        self.scale = {(self.key[0] + step) % 12 for step in self.key[1]}

    # ── Help for the parts ──

    def rng(self, section, name):
        return random.Random(f"{self.seed}/{section.index}/{name}")

    def seconds(self, beat):
        return beat * self.beat

    def late(self, rng, spread):
        """A player is never on the beat to the sample. The spread is in milliseconds, and no note is far off."""
        return max(-2.2, min(2.2, rng.gauss(0, 1))) * spread / 1000

    def plays(self, section, part, beat):
        """Does a part play at a beat? A long section starts with fewer parts, and fills up before a stronger one."""
        if part not in section.parts:
            return False
        power = section.power(beat)
        if section.parts[part] <= 0:
            return True
        bars = (section.end - section.start) // self.meter
        long = bars >= 8 and not section.form.drives
        if bars >= 16:
            # Every second eight bars of a long section have less in them, as a verse does.
            power -= 0.07 * ((beat - section.start) // (8 * self.meter) % 2)
        if long and not section.blow and beat - section.start < 4 * self.meter:
            power -= 0.11
        if long and section.swell and section.end - beat <= 4 * self.meter:
            power += 0.1
        return power >= section.parts[part]

    def turn(self, section, part, beat, count, bars=4):
        """Which of `count` ways a part plays this phrase. The first phrase has the first way, and after that no phrase
        has the way of the two before it, so a long section does not go around in a circle."""
        row = self.turns.setdefault((section.index, part, count, bars), [0])
        phrase = max(0, (beat - section.start) // (bars * self.meter))
        while len(row) <= phrase:
            options = [k for k in range(count) if k not in row[-2 if count > 2 else -1:]]
            row.append(random.Random(f"{self.seed}/{section.index}/{part}/turn {len(row)}").choice(options))
        return row[phrase]

    def play(self, section, note, named=False):
        """Add a note, when its section may play the part. What a plan names itself always plays."""
        if named or note.part in EFFECTS or section.may(note.part):
            self.notes[section.index].append(note)

    def put(self, section, part, beat, beats, note=0, level=1.0, shift=0.0, named=False, **how):
        """Add a note. A note in a rest, or in the break before a blow, is not played. One that reaches into it stops there,
        and what stays comes back after it. In a breath, the small sounds of the rhythm wait."""
        form = section.form
        if part in THIN and not named and form.thin(self.seconds(beat)):
            return
        if form.rests and not named and part not in EFFECTS:
            stays = part not in BREAKS
            for at, until, hard in form.pieces(beat, beats):
                if at > beat + 1e-6 and not stays:
                    break
                cut = until < beat + beats - 1e-6
                more = {**how, **({"fall": min(max(how.get("fall") or 0.6, 0.5), 1.2)} if cut and stays else {}), **({"rise": 0.1 if hard else max(how.get("rise") or 0.3, 0.6)} if hard is not None and stays and at > beat else {})}
                self._put(section, part, at, until - at, note, level, shift, named, **more)
            return
        self._put(section, part, beat, beats, note, level, shift, named, **how)

    def _put(self, section, part, beat, beats, note, level, shift, named, **how):
        last = section.end - section.cut
        if part in BREAKS and beat >= last - 1e-6:
            return
        seconds = self.seconds(min(beats, section.end - beat + (0 if part in BREAKS else 0.05)))
        if beat + beats > last and section.cut and part not in EFFECTS:
            seconds = self.seconds(max(0.1, last - beat))
            how["fall"] = min(how.get("fall") or 0.3, 0.3)
        at = max(0.0, self.seconds(beat) + shift)
        if part in SOFTER and not named:
            level *= 1.2 * (1 - (1 - SOFTER[part]) * self.speech.busy(at, 0.2))
        self.play(section, Note(part, at, max(0.04, seconds), note, level, **how), named)

    def bars(self, section):
        beat = section.start
        while beat < section.end:
            yield beat, min(self.meter, section.end - beat)
            beat += self.meter

    def chord_at(self, section, beat):
        for start, beats, chord in section.slots:
            if beat < start + beats:
                return chord
        return section.slots[-1][2]

    def light(self, section, beat, more=0.0):
        """How bright what stays is. Under the voice it is darker."""
        dark = 0.12 * self.speech.busy(self.seconds(beat), self.beat * self.meter)
        return max(0.0, min(1.0, 0.12 + 0.75 * section.power(beat) - MOODS[section.mood].darker - dark + more))

    # ── What stays ──

    def held(self, section, part, low, high, count, level=1.0, rise=0.5, fall=1.0, more=0.0):
        """Chords of voices that move by small steps. A note that two chords share is held, and not played again."""
        active = [slot for slot in section.slots if self.plays(section, part, slot[0])]
        if not active:
            return
        rows, before = [], self.before.get(part)
        if before is not None and len(before) != count:
            before = None
        for beat, _, chord in active:
            # Every eight bars, the same chords come in another place of the keyboard.
            drift = (0, 3, -3, 5)[self.turn(section, part, beat, 4, 8)]
            before = harmony.voicing(chord, before, low + drift, high + drift, count)
            rows.append(before)
        self.before[part] = before
        rng = self.rng(section, part)
        for voice in range(count):
            start = None
            for k, (beat, beats, _) in enumerate(active):
                if start is None:
                    start = beat
                follows = k + 1 < len(active) and active[k + 1][0] == beat + beats and rows[k + 1][voice] == rows[k][voice] and active[k + 1][0] - start < 8 * self.meter
                if follows:
                    continue
                first = start == section.start
                quick = min(rise, 0.05) if first and section.blow > 0.3 else rise
                # The outer voices carry the chord. The voices inside are softer.
                share = (0.95 if voice == 0 else 1.0 if voice == count - 1 else 0.82)
                self.put(section, part, start, beat + beats - start, rows[k][voice], level * share * rng.uniform(0.94, 1.04), light=(self.light(section, start, more), self.light(section, beat + beats - 0.5, more + 0.06)), rise=quick, fall=fall)
                start = None

    def pad(self, section):
        bright = section.like in ("wonder", "triumph")
        self.held(section, "pad", 55 if bright else 53, 76 if bright else 73, 4, rise=0.75 if section.energy[0] < 0.5 else 0.35)
        # One low voice under the chord: without it, there is nothing between the bass and the middle.
        last = 48
        for beat, beats, chord in section.slots:
            if self.plays(section, "pad", beat):
                last = near(chord.bass, (last + 49) // 2)
                self.put(section, "pad", beat, beats, last, 0.85, light=(0.1, 0.15), rise=0.05 if section.blow > 0.3 and beat == section.start else 0.5, fall=0.8)

    def choir(self, section):
        self.held(section, "choir", 60, 79, 3, rise=0.7, fall=1.2)

    def shimmer(self, section):
        """Light far over the chord. It comes and goes by itself, and it is gone before a note could be named."""
        self.held(section, "shimmer", 74, 93, 3, level=0.8, rise=1.8, fall=2.2)

    def strings(self, section):
        """High strings on the chord, and a cello line that moves once in a bar or more."""
        tense = section.like == "tense"
        if section.mood == "heart" or section.like not in ("intimate", "calm"):
            self.held(section, "strings", 62 if not tense else 69, 84 if not tense else 86, 3, level=0.9, rise=0.45, fall=0.7)
        last = None
        for beat, beats, chord in section.slots:
            if not self.plays(section, "strings", beat):
                continue
            third, top = chord.notes[1], chord.notes[-1]
            way = self.turn(section, "cello", beat, 5)
            steps = ((chord.bass, third), (third, chord.fifth), (chord.fifth, chord.bass), (chord.bass, third, top), (top, third, chord.bass))[way]
            steps = steps[:1] if beats < self.meter else steps[:2] if beats < 2 * self.meter and self.meter == 4 else steps
            shares = [1 / len(steps)] * len(steps) if way % 2 == 0 or len(steps) != 2 else [0.75, 0.25]
            at = beat
            for note, share in zip(steps, shares):
                pitch = near(note, last if last is not None else 50)
                pitch = pitch + 12 if pitch < 45 else pitch - 12 if pitch > 58 else pitch
                self.put(section, "strings", at, beats * share, pitch, 1.0, light=(self.light(section, beat), self.light(section, beat, 0.12)), rise=0.22, fall=0.5)
                at, last = at + beats * share, pitch

    def horns(self, section):
        last = None
        for beat, beats, chord in section.slots:
            if not self.plays(section, "horns", beat):
                continue
            drift = (0, 2, -2)[self.turn(section, "horns", beat, 3, 8)]
            row = harmony.voicing(chord, last, 50 + drift, 66 + drift, 3)
            last = row
            power = section.power(beat)
            for at in range(0, beats, self.meter):
                size = min(self.meter, beats - at)
                # One long breath, two, or a push into the next bar.
                way = self.turn(section, "breath", beat + at, 3) if power > 0.6 else 0
                cuts = ((0, size),) if way == 0 or size < 3 else ((0, size / 2), (size / 2, size)) if way == 1 else ((0, size - 1), (size - 0.5, size))
                for start, end in cuts:
                    for note in row:
                        self.put(section, "horns", beat + at + start, end - start - 0.1, note, 0.9, light=(0.35 + 0.4 * power, 0.25 + 0.2 * power), rise=0.07 if at or start or section.blow else 0.16, fall=0.35)

    def drone(self, section):
        tonic = self.key[0] if section.like not in ("tense", "drive") or self.key[1] is harmony.MINOR else section.chosen[0].root
        low = near(tonic, 37)
        length = section.end - section.start
        for at in range(0, length, 8 * self.meter):
            beats = min(8 * self.meter, length - at)
            third = low + (15 if (low + 3) % 12 in self.scale else 16)
            rows = (((7, 0.6), (12, 0.75), (19, 0.4), (24, 0.32)), ((12, 0.8), (third - low, 0.4), (24, 0.3)), ((7, 0.7), (12, 0.5), (third - low, 0.35), (19, 0.4)), ((12, 0.9), (19, 0.6), (24, 0.4)))
            for step, level in ((0, 1.0), *rows[self.turn(section, "drone", section.start + at, 4, 8)]):
                note = low + step
                self.put(section, "drone", section.start + at, beats, note, level, light=(self.light(section, section.start + at), self.light(section, section.start + at + beats, 0.1)), rise=0.05 if section.blow > 0.5 and not at else 1.2, fall=1.6)
            # The floor under it: what a listener feels before a dark scene says anything.
            floor = near(tonic, 31)
            self.put(section, "sub", section.start + at, beats, floor + 12 if floor < 26 else floor, 0.9, rise=0.05 if section.blow > 0.5 and not at else 1.4, fall=1.2)
        # One thin high note of strings, far away.
        if section.like == "tense" and "strings" in section.parts and 0.35 <= section.energy[1] < section.parts["strings"]:
            for at in range(self.meter if length >= 4 * self.meter else 0, length, 8 * self.meter):
                beats = min(8 * self.meter, length - at)
                note = (tonic + 7, tonic, tonic + 7, tonic + 12)[self.turn(section, "far", section.start + at, 4, 8)]
                self.put(section, "strings", section.start + at, beats, near(note, 81), 0.35, light=(0.1, 0.35), rise=2.0, fall=1.6)
        # A half step over the fifth that comes and goes, where the key has it: nothing is said, and nothing is safe.
        rng = self.rng(section, "dread")
        for beat, beats in self.bars(section):
            bar = (beat - section.start) // self.meter
            if bar % 4 == 2 and section.power(beat) > 0.25 and (low + 20) % 12 in self.scale and rng.random() < 0.8:
                self.put(section, "drone", beat + rng.choice((0, 1)), beats * rng.choice((1.0, 1.6, 2.4)), low + 20, 0.22, light=(0.1, 0.3), rise=1.1, fall=1.2)

    def air(self, section):
        """What is high and has no note, so that a dark section has a top. It comes and goes by itself."""
        for at in range(0, section.end - section.start, 4 * self.meter):
            beat = section.start + at
            if self.plays(section, "air", beat):
                self.put(section, "air", beat, min(4 * self.meter, section.end - beat), 81, 1.0, rise=2.4, fall=1.6)

    def sub(self, section):
        for beat, beats, chord in section.slots:
            if not self.plays(section, "sub", beat):
                continue
            low = near(chord.bass, 33)
            # Under a word it comes in softly. In a pause it answers the voice.
            rise = 0.04 if section.blow and beat == section.start else 0.12 + 0.3 * self.speech.busy(self.seconds(beat), 0.3)
            way = self.turn(section, "sub", beat, 3)
            # It holds, or it starts again in the middle, or it goes to the fifth before the next chord.
            cuts = ((0, beats, low),) if way == 0 or beats < self.meter else ((0, beats / 2, low), (beats / 2, beats, low)) if way == 1 else ((0, beats - 1, low), (beats - 1, beats, near(chord.fifth, low - 3)))
            for start, end, note in cuts:
                self.put(section, "sub", beat + start, end - start, note, 1.0, rise=rise, fall=0.22)

    # ── What moves ──

    def pedal(self, section, chord, beat):
        """The note that a tense section stands on: the root of its first chord, where that does not rub against this one."""
        root = section.chosen[0].root
        # In some phrases of a long section it walks with the chords.
        return chord.bass if self.turn(section, "pedal", beat, 3) == 1 or any((note - root) % 12 in (1, 11) for note in (*chord.notes, chord.bass)) else root

    def bass(self, section):
        rng = self.rng(section, "bass")
        four = self.meter == 4
        rhythms = ((0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5), (0, 0.5, 1, 2, 2.5, 3, 3.5), (0, 0.75, 1.5, 2, 2.75, 3.5), (0, 0.5, 1.5, 2, 2.5, 3.5), (0, 1, 1.5, 2, 3, 3.5)) if four else ((0, 0.5, 1, 1.5, 2, 2.5), (0, 0.5, 1.5, 2, 2.5), (0, 0.75, 1.5, 2.25), (0, 1, 1.5, 2), (0, 1, 2, 2.5))
        for beat, beats, chord in section.slots:
            low = near(chord.bass, 35)
            fifth = near(chord.fifth, low + 5)
            for at in range(0, beats, self.meter):
                now = beat + at
                size, closing = min(self.meter, beats - at), at + self.meter >= beats and beats >= self.meter
                power = section.power(now)
                if section.like == "tense":
                    floor = near(self.pedal(section, chord, now), 35)
                    marks = rhythms[self.turn(section, "bass", now, 5)]
                    for k in marks:
                        if k < size and self.plays(section, "bass", now + int(k)):
                            self.put(section, "bass", now + k, 0.42, floor, (0.95 if k == 0 else 0.72) * rng.uniform(0.93, 1.05), force=0.2 + 0.3 * power)
                elif section.like in ("drive", "triumph"):
                    way = self.turn(section, "bass", now, 6)
                    bounce = way == 5
                    for k in rhythms[way % 5]:
                        if k >= size or not self.plays(section, "bass", now + int(k)):
                            continue
                        off = k != int(k)
                        note = low + 12 if off and (bounce or (closing and k >= size - 1 and power > 0.45)) else fifth if off and k >= size - 2 and rng.random() < 0.2 else low
                        self.put(section, "bass", now + k, 0.44, note, ((1.0 if k == 0 else 0.9) if not off else 0.74) * rng.uniform(0.93, 1.05), force=0.35 + 0.5 * power)
                elif self.plays(section, "bass", now):
                    self.put(section, "bass", now, size - 1.2 if size > 2 else size, low, 0.95, force=0.2 + 0.3 * power)
                    if size == self.meter and rng.random() < 0.4 + 0.3 * power:
                        self.put(section, "bass", now + size - 1, 0.9, fifth - 12 * (fifth > 43), 0.7, force=0.2 + 0.3 * power)

    def ladder(self, chord, center, count):
        """The notes of a chord from a place up, for a run."""
        root = near(chord.root, center)
        steps = [root + 12 * octave + step for octave in range(-1, 4) for step in chord.ladder]
        start = min(range(len(steps)), key=lambda k: abs(steps[k] - center))
        return steps[start:start + count]

    def pluck(self, section):
        """An arpeggio. Under the voice it keeps its rhythm, and loses its edge and its top."""
        rng = self.rng(section, "pluck")
        drive = section.like in ("drive", "triumph")
        center = 64 if drive else 69 if section.like == "wonder" else 62
        first = rng.randrange(len(RUNS))
        for beat, beats, chord in section.slots:
            ladder = self.ladder(chord, center - 4, 10)
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "pluck", now):
                    continue
                power = section.power(now)
                # Little energy is one note in a beat, and then two, and then four.
                fine = 4 if power >= (0.5 if drive else 0.6) else 2 if power >= (0.25 if drive else 0.42) else 1
                order = RUNS[(first + self.turn(section, "pluck", now, len(RUNS))) % len(RUNS)]
                # The same run from another note of the chord is its inversion, and a rest in it is another rhythm.
                from_ = (1, 0, 2, 3)[self.turn(section, "register", now, 4)]
                rests = RESTS[fine][self.turn(section, "rests", now, len(RESTS[fine]))]
                accents = ((0, 3, 6, 8, 11, 14), (0, 4, 8, 12), (0, 6, 8, 12), (0, 3, 8, 10, 14))[self.turn(section, "accents", now, 4)] if drive else (0, 4, 8, 12)
                for k in range(fine):
                    place = (at % self.meter) * fine + k
                    if rests[place % len(rests)] == ".":
                        continue
                    time = now + k / fine
                    busy = self.speech.busy(self.seconds(time), self.beat)
                    strong = place * (4 // fine) % 16 in accents
                    note = ladder[min(order[place % 8] + from_ + (1 if place >= 8 and not drive else 0), len(ladder) - 1)]
                    level = (1.0 if strong else 0.66) * rng.uniform(0.86, 1.08) * (1 - 0.26 * busy)
                    force = min(1.0, max(0.05, (0.2 + 0.65 * power) * (1 if strong else 0.75) - 0.2 * busy))
                    self.put(section, "pluck", time, 0.6 if fine == 2 else 0.4, note, level, self.late(rng, 4), pan=0.5 * (1 if place % 2 else -1) * rng.uniform(0.6, 1), force=round(force * 4) / 4)

    def spiccato(self, section):
        rng = self.rng(section, "spiccato")
        tense = section.like == "tense" or section.mood == "chase"
        shapes = ((0, 3, 6), (0, 2, 5), (0, 4, 6), (0, 3, 5, 7), (0, 1, 4, 6)) if self.meter == 4 else ((0, 3), (0, 2, 4), (0, 4), (0, 1, 3), (0, 3, 5))
        for beat, beats, chord in section.slots:
            root = near(self.pedal(section, chord, beat) if tense else chord.bass, 48)
            weak = (root, near(chord.fifth, 55), near(chord.notes[1], 55)) if tense else (near(chord.fifth, 55), root, near(chord.notes[1], 55))
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "spiccato", now):
                    continue
                power = section.power(now)
                fine = 4 if power > (0.5 if section.mood == "chase" else 0.8) else 2
                accents = shapes[self.turn(section, "bows", now, len(shapes))]
                low = weak[self.turn(section, "strings short", now, 3)]
                rests = self.turn(section, "short rests", now, 3)
                grow = 0.72 + 0.28 * (((now - section.start) % (4 * self.meter)) / (4 * self.meter))
                for k in range(fine):
                    half = (at % self.meter) * 2 + k * 2 / fine
                    strong = half in accents
                    if not strong and (rests == 1 and half % 2 or rests == 2 and half == int(half) and half % 4 == 2):
                        continue
                    busy = self.speech.busy(self.seconds(now + k / fine), self.beat)
                    level = (1.0 if strong else 0.58 if half == int(half) else 0.42) * grow * rng.uniform(0.88, 1.06) * (1 - 0.22 * busy)
                    row = (root, root + 12) if strong else (low,)
                    for note in row:
                        self.put(section, "spiccato", now + k / fine, 0.3, note, level * (0.8 if len(row) > 1 else 1), self.late(rng, 5), force=round(min(1, 0.25 + 0.6 * power) * (1 if strong else 0.7) * 4) / 4)

    def keys(self, section):
        """A piano. A low note, and the chord in the order that a hand finds it."""
        rng = self.rng(section, "keys")
        last = None
        for beat, beats, chord in section.slots:
            drift = (0, 4, -3, 2)[self.turn(section, "keys", beat, 4, 8)]
            row = harmony.voicing(chord, last, 57 + drift, 74 + drift, 4)
            last = row
            for at in range(0, beats, self.meter):
                now = beat + at
                if not self.plays(section, "keys", now):
                    continue
                size = min(self.meter, beats - at)
                power = section.power(now)
                ring = size + 0.4
                low = near(chord.bass, 43 if at == 0 else 45)
                if section.like == "heist":
                    low = None
                # A player leans into the middle of a phrase, and lets its end go.
                lean = 0.86 + 0.16 * ((now - section.start) % (4 * self.meter)) / (4 * self.meter) if (now - section.start) // self.meter % 4 < 3 else 0.84
                soft = lambda level: level * lean * rng.uniform(0.82, 1.1)
                if low is not None:
                    self.put(section, "keys", now, ring, low, soft(0.56), self.late(rng, 6), force=0.35)
                if section.like == "heist":
                    self.comp(section, now, size, row, power, rng)
                    continue
                if section.like in ("wonder", "drive", "triumph"):
                    # The chord at once, in two, in three that do not fall on the beat, or note by note.
                    way = self.turn(section, "hands", now, 4)
                    for start in ((0,), (0, size / 2), (0, 1.5, 2.5), (0,))[way]:
                        for k, note in enumerate(row):
                            if start < size:
                                self.put(section, "keys", now + start + (k * 0.5 if way == 3 and size >= 2 else 0), ring - start, note, soft((0.6 if start == 0 else 0.48) * top(k)), self.late(rng, 4) + 0.012 * k, force=0.35 + 0.3 * power)
                    continue
                shape = rng.choice(((0, 1, 2, 3, 2, 1), (0, 2, 1, 3, 1, 2), (1, 2, 3, 2, 1, 2), (0, 1, 3, 2, 3, 1)))
                # With little energy, the right hand has some notes on the beats, and the rest of the bar is the pedal.
                thin = power < 0.42
                places = [0.5 * k for k in range(2 if thin else 1, 2 * size, 2 if thin else 1)]
                sung = False
                for k, place in enumerate(places):
                    time = now + place
                    busy = self.speech.busy(self.seconds(time), self.beat)
                    keep = (0.14 if thin else 0.42) + 0.4 * power + (0.28 if place == int(place) else 0) - (0.1 * busy if section.like == "intimate" else 0)
                    # A bar has one high note at least, so that a hand does not leave a low note alone.
                    alone = not sung and k == len(places) - 1 - (len(places) > 2)
                    if rng.random() > keep and not alone:
                        continue
                    sung = True
                    if alone:
                        self.put(section, "keys", time, size - place + 0.6, row[-1], soft(0.5 * top(3)), self.late(rng, 9), force=0.3 + 0.2 * power)
                        continue
                    self.put(section, "keys", time, size - place + 0.6, row[shape[k % 6]], soft((0.62 if place == int(place) else 0.5) * top(shape[k % 6])), self.late(rng, 9), force=0.3 + 0.2 * power)

    def bells(self, section):
        """Small lights over the chord. More of them where the voice is silent."""
        rng = self.rng(section, "bells")
        if section.like not in ("wonder", "triumph") and not MOODS[section.mood].lights and "bells" not in (*section.given.get("instruments", ()), *section.given.get("add", ())):
            return
        for beat, beats in self.bars(section):
            if not self.plays(section, "bells", beat):
                continue
            chord = self.chord_at(section, beat)
            notes = self.ladder(chord, 79, 5)
            for k in range(2 * beats):
                time = beat + k / 2
                busy = self.speech.busy(self.seconds(time), self.beat)
                if rng.random() < (0.03 if busy > 0.5 else 0.16):
                    self.put(section, "bells", time, 2, rng.choice(notes), rng.uniform(0.4, 0.75), self.late(rng, 5), pan=rng.uniform(-0.6, 0.6), force=0.5)

    # ── The parts of a machine, of a laboratory, and of a band in a cellar ──

    def pulse(self, section):
        """A bass that beats like a motor, in eighths or in sixteenths. It has the root, and the octave now and then."""
        rng = self.rng(section, "pulse")
        rows = ("xxxxxxxx", "x.xxx.xx", "xx.xx.xx", "x.xx.xx.")
        for beat, beats, chord in section.slots:
            low = near(chord.bass, 35)
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "pulse", now):
                    continue
                power = section.power(now)
                fine = 4 if power > 0.42 or section.mood == "chase" else 2
                row = rows[self.turn(section, "pulse", now, len(rows)) if fine == 4 else 0]
                for k in range(fine):
                    place = (at % self.meter) * fine + k
                    if row[place % len(row)] == ".":
                        continue
                    strong = place % fine == 0
                    up = fine == 4 and place % 8 == 7 and (section.like == "drive" and rng.random() < 0.5)
                    self.put(section, "pulse", now + k / fine, 0.9 / fine, low + 12 * up, (1.0 if strong else 0.74) * rng.uniform(0.94, 1.04), force=round(min(1.0, 0.15 + 0.7 * power + 0.12 * strong) * 4) / 4)

    def seq(self, section):
        """A row of short notes that does not have the length of a bar, so it comes back each time in another place."""
        rng = self.rng(section, "seq")
        shapes = ((0, 2, 1, 3, 2), (0, 3, 1, 4, 2, 3, 1), (0, 1, 3, 1, 2, 4), (0, 4, 2, 0, 3))
        for beat, beats, chord in section.slots:
            ladder = self.ladder(chord, 62, 8)
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "seq", now):
                    continue
                power = section.power(now)
                shape = shapes[self.turn(section, "seq", now, len(shapes), 8)]
                fine = 4 if power > 0.4 else 2
                for k in range(fine):
                    count = (now - section.start) * fine + k
                    if fine == 4 and count % 16 in ((11,), (6, 13), (), (3, 10, 15))[self.turn(section, "seq rests", now, 4)]:
                        continue
                    busy = self.speech.busy(self.seconds(now + k / fine), self.beat)
                    note = ladder[min(shape[count % len(shape)], len(ladder) - 1)]
                    accent = count % len(shape) == 0
                    self.put(section, "seq", now + k / fine, 0.25, note, (1.0 if accent else 0.62) * rng.uniform(0.92, 1.05) * (1 - 0.25 * busy), pan=0.35 * (-1) ** count, force=round(min(1.0, max(0.1, 0.2 + 0.6 * power + 0.15 * accent - 0.2 * busy)) * 4) / 4)

    def mallet(self, section):
        """Wooden bars: two hands, one that keeps the time and one that answers it."""
        rng = self.rng(section, "mallet")
        for beat, beats, chord in section.slots:
            ladder = self.ladder(chord, 64, 7)
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "mallet", now):
                    continue
                power = section.power(now)
                shape = ((0, 2, 1, 2), (1, 3, 2, 4), (0, 3, 2, 3), (2, 4, 3, 1))[self.turn(section, "mallet", now, 4)]
                rests = RESTS[2][self.turn(section, "mallet rests", now, len(RESTS[2]))]
                for k in range(1 if power < 0.4 else 2 if power < 0.6 else 4):
                    fine = 2 if power < 0.6 else 4
                    place = (at % self.meter) * 2 + k * 2 / fine
                    if rests[int(place) % len(rests)] == "." or (place != int(place) and rng.random() < 0.55):
                        continue
                    busy = self.speech.busy(self.seconds(now + k / fine), self.beat)
                    note = ladder[min(shape[int(place) % 4] + (1 if place >= 4 else 0), len(ladder) - 1)]
                    self.put(section, "mallet", now + k / fine, 0.6, note, (0.95 if place % 2 == 0 else 0.6) * rng.uniform(0.86, 1.06) * (1 - 0.25 * busy), self.late(rng, 6), pan=-0.25 + 0.5 * (int(place) % 2), force=0.5)

    def pizz(self, section):
        """Strings that are plucked: a few notes, and air between them."""
        rng = self.rng(section, "pizz")
        heist = section.like == "heist"
        rows = ((0, 1.5, 3), (0.5, 2), (0, 1, 2.5, 3), (1, 1.5, 3.5)) if self.meter == 4 else ((0, 1.5), (0.5, 2), (0, 1, 2))
        for beat, beats, chord in section.slots:
            ladder = self.ladder(chord, 57 if heist else 60, 6)
            for at in range(0, beats, self.meter):
                now = beat + at
                for n, place in enumerate(rows[self.turn(section, "pizz", now, len(rows))]):
                    if place >= min(self.meter, beats - at) or not self.plays(section, "pizz", now + int(place)):
                        continue
                    place = int(place) + (SWING if heist and place % 1 else place % 1)
                    busy = self.speech.busy(self.seconds(now + place), self.beat)
                    if rng.random() > 0.9 - 0.2 * busy:
                        continue
                    note = ladder[min((0, 2, 1, 3)[n % 4] + self.turn(section, "pizz place", now, 2), len(ladder) - 1)]
                    for octave in (0, 12) if section.power(now) > 0.6 else (0,):
                        self.put(section, "pizz", now + place, 0.5, note + octave, (0.9 if place == 0 else 0.7) * rng.uniform(0.86, 1.06) * (1 - 0.2 * busy), self.late(rng, 8), pan=0.3 * (-1) ** n, force=0.5)

    def ping(self, section):
        """The small sounds of instruments that measure: high, short, and not often. None of them is under a word."""
        rng = self.rng(section, "ping")
        for beat, beats in self.bars(section):
            chord = self.chord_at(section, beat)
            notes = self.ladder(chord, 84, 5)
            for k in range(4 * beats):
                at = beat + k / 4
                if self.plays(section, "ping", int(at)) and self.speech.busy(self.seconds(at), 0.3) < 0.2 and rng.random() < 0.20:
                    self.put(section, "ping", at, 0.2, rng.choice(notes), rng.uniform(0.35, 0.8), 0, pan=rng.uniform(-0.7, 0.7), force=0.5)

    def upright(self, section):
        """A double bass that is plucked. In a heist it walks, one note for each beat, and it leads into the next chord."""
        rng = self.rng(section, "upright")
        for index, (beat, beats, chord) in enumerate(section.slots):
            low, fifth, third = near(chord.bass, 38), near(chord.fifth, 40), near(chord.notes[1], 41)
            after = section.slots[index + 1][2].bass if index + 1 < len(section.slots) else chord.bass
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "upright", now):
                    continue
                if section.like != "heist":
                    if at % self.meter == 0 or (at % self.meter == self.meter - 1 and rng.random() < 0.35):
                        self.put(section, "upright", now + (0.5 if at % self.meter else 0), 1.6, low if at % self.meter == 0 else fifth, 0.9, self.late(rng, 8), force=0.4)
                    continue
                place, last = at % self.meter, at == beats - 1
                # The last note of a chord is a half step or a step from the next one.
                note = near(after, low) + rng.choice((-1, 1, 2)) if last and beats >= 2 else (low, third, fifth, near(chord.ladder[-1] + chord.root, 42))[(place + self.turn(section, "walk", now, 2)) % 4] if place else low
                self.put(section, "upright", now, 0.92, note, (1.0 if place % 2 == 0 else 0.85) * rng.uniform(0.92, 1.05), self.late(rng, 9), force=0.6)
                if rng.random() < 0.18:
                    self.put(section, "upright", now + SWING, 0.3, note, 0.45, self.late(rng, 6), force=0.3)

    def comp(self, section, now, size, row, power, rng):
        """The keys of a small band: short chords between the beats."""
        shapes = ((SWING, 2), (SWING, 2 + SWING), (1, 2 + SWING), (SWING, 1, 3))
        for start in shapes[self.turn(section, "comp", now, len(shapes))]:
            if start < size:
                long = rng.random() < 0.3
                for k, note in enumerate(row):
                    self.put(section, "keys", now + start, 1.2 if long else 0.32, note, rng.uniform(0.42, 0.56) * (0.8 + 0.3 * power) * top(k, len(row)), self.late(rng, 6) + 0.008 * k, force=0.35)

    # ── Drums ──

    def soft_drums(self, section, now, at, count, power, hit):
        """A kick that is felt: one or two in a bar, and a third that answers when there is more energy."""
        way = self.turn(section, "soft", now, 4)
        if section.like == "heist":
            rows = ((0, 1.0), (2, 0.7)) if way < 2 else ((0, 1.0), (1 + SWING, 0.6), (2, 0.6))
        elif self.meter == 3:
            rows = ((0, 1.0), *(((1.5, 0.5),) if way == 2 else ()))
        else:
            rows = (((0, 1.0), (2.5, 0.6)), ((0, 1.0), (1.5, 0.5)), ((0, 1.0), (1.75, 0.5), (2.5, 0.65)), ((0, 1.0), (3.5, 0.45)))[way]
        for place, level in rows:
            if int(place) == at and (place == 0 or power > 0.4 or count % 2):
                hit("softkick", now + place - at, level, 4, force=0.3 + 0.4 * power)

    def brushes(self, section, now, at, count, air, hit, rng):
        """A brush that turns on the skin of a drum, and a tap of it on the back beat."""
        if at % 2 == 0:
            self.put(section, "brush", now, 1.8, 0, 0.5 * rng.uniform(0.85, 1.05) * air, self.late(rng, 8), pan=-0.15, force=0.0)
        back = at in (1, 3) if self.meter == 4 and section.like == "heist" else at == 2
        if back:
            hit("brush", now, 0.9 * air, 5, pan=0.1, force=1.0)
        elif section.like == "heist" and rng.random() < 0.25:
            hit("brush", now + SWING, 0.4 * air, 5, pan=0.1, force=1.0)

    def kicks(self, section, now, at, power):
        """Where the kick is in one beat, as (time, level, force). Each phrase of a long section has a way of its own."""
        meter, large = self.meter, section.like in ("drive", "triumph")
        bar = (now - section.start) // meter
        way = self.turn(section, "kick", now, 4)
        if section.like == "tense":
            # A heart: two beats near each other.
            beats = ((0, 2), (0,), (0, 1), (0, 3))[way] if meter == 4 else ((0,), (0, 1), (0, 2), (2,))[way]
            return [(0, 0.72, 0.3), (0.5, 0.45, 0.2)] if at in beats else []
        if not large:
            if at == 0 or (meter == 4 and at == 2 and power > 0.7):
                return [(0, 0.75, 0.3)] + ([(0.5, 0.4, 0.2)] if at == 2 or (power > 0.75 and meter == 4) or way == 2 else [])
            return [(0.5, 0.4, 0.2)] if way == 3 and at == meter - 2 else []
        force = 0.5 + 0.4 * power
        if meter == 3:
            return [(0, 1.0, force)] if at == 0 else [(0.5, 0.6, 0.5)] if at == 2 and (power > 0.6 or way == 1) and way != 2 else [(0.5, 0.55, 0.5)] if at == 1 and way == 2 else []
        if power < 0.5:
            return [(0, 1.0 if at == 0 else 0.9, force)] if at in (0, 2) else [(0.5, 0.6, 0.4)] if at == 1 and way in (1, 2) else []
        # On each beat, or with a push, or broken, or with two bars that breathe first.
        if way == 2:
            return {0: [(0, 1.0, force), (0.75, 0.6, 0.5)], 1: [(0.5, 0.75, force)], 2: [(0, 0.7, force), (0.5, 0.85, force)], 3: [(0.75, 0.6, 0.5)]}[at]
        if way == 3 and bar % 4 < 2 and at % 2:
            return []
        push = at == meter - 1 and bar % 2 and (power > 0.75 or way == 1)
        return [(0, 1.0 if at == 0 else 0.9, force)] + ([(0.75, 0.6, 0.5)] if push else [])

    def drums(self, section):
        rng = self.rng(section, "drums")
        on = lambda part, beat: self.plays(section, part, beat)
        hit = lambda part, beat, level, spread=2.0, note=0, **how: self.put(section, part, beat, 0.5, note, level, self.late(rng, spread), **how)
        mood, meter = section.like, self.meter
        large = mood in ("drive", "triumph")
        for beat, beats in self.bars(section):
            power = section.power(beat)
            count = (beat - section.start) // meter
            closing = beat + meter >= section.end
            ending = closing or count % 4 == 3
            air = 1 - 0.2 * self.speech.busy(self.seconds(beat), self.beat * beats)
            way = {part: self.turn(section, part, beat, ways) for part, ways in (("clap", 3), ("hats", 4), ("shaker", 3), ("taiko", 4), ("toms", 3), ("tick", 4), ("kick", 4))}
            for at in range(beats):
                now = beat + at
                if on("kick", now):
                    for late, level, force in self.kicks(section, now, at, power):
                        hit("kick", now + late, level, 0.6 if late == 0 and large else 1, force=force)
                if on("softkick", now) and not on("kick", now):
                    self.soft_drums(section, now, at, count, power, hit)
                if on("brush", now):
                    self.brushes(section, now, at, count, air, hit, rng)
                back = at in (1, 3) if meter == 4 and large and not (way["clap"] == 2 and way["kick"] == 2) else at == 2
                if on("clap", now):
                    if back:
                        hit("clap", now, 0.95 * air, 2, force=0.5 + 0.4 * power)
                    elif large and way["clap"] == 1 and at == meter - 1 - (meter == 4) and count % 2:
                        hit("clap", now + 0.75, 0.4 * air, 3, force=0.3)
                if on("snap", now) and (at in (1, 3) if mood == "heist" and meter == 4 else at == 2 or (meter == 4 and mood == "intimate" and at == 1 and count % 2)):
                    hit("snap", now, 0.8 * air, 4)
                if on("tick", now):
                    for k in ((0, 0.5), (0,), (0, 0.75), (0.5,))[way["tick"]] if power > 0.5 else ((0,) if at % 2 == 0 else ()):
                        hit("tick", now + k, (0.8 if at == 0 and not k else 0.5) * air, 1.5, pan=0.35 if k else -0.35)
                if on("hats", now):
                    self.hats(section, now, at, power, way["hats"], air, hit, rng)
                    if ending and at == meter - 1 and mood != "tense":
                        hit("openhat", now + 0.5, 0.8 * air, 2, pan=-0.2)
                if on("shaker", now) and not (way["shaker"] == 2 and count % 4 < 2):
                    for k in range(4):
                        if way["shaker"] == 1 and k % 2:
                            continue
                        # A shaker starts to move before the beat that it plays.
                        level = (0.9 if k == 2 else 0.7 if k == 0 else 0.45) * rng.uniform(0.85, 1.1) * air
                        self.put(section, "shaker", now + k / 4, 0.5, 0, level, self.late(rng, 4) - (0.06 if k % 2 else 0.04), pan=-0.35, force=float(k % 2))
                if on("taiko", now):
                    self.taikos(section, now, at, count, power, way["taiko"], hit)
                if on("toms", now) and not (ending and at == meter - 1):
                    shapes = ((1, 0, 0, 0.55, 0, 0, 0.75, 0, 0, 0.5, 0, 0, 0.8, 0, 0.4, 0), (1, 0, 0.5, 0, 0, 0.6, 0, 0, 0.8, 0, 0, 0.5, 0, 0.6, 0, 0), (1, 0, 0, 0, 0.6, 0, 0, 0.5, 0, 0, 0.75, 0, 0.5, 0, 0, 0.6))
                    for k in range(4):
                        level = shapes[way["toms"]][at * 4 + k]
                        if level:
                            hit("toms", now + k / 4, level * 0.8 * air, 3, pan=0.5 * (-1) ** (at + k), note=self.tom(at * 4 + k), force=0.3 + 0.4 * power)
            if ending and (on("toms", beat) or on("taiko", beat)) and beats == meter and (not closing or section.swell):
                self.fill(section, beat + meter - (2 if closing and section.swell else 1), beat + meter, 0.62 + 0.3 * power)

    def hats(self, section, now, at, power, way, air, hit, rng):
        if section.like == "heist":
            # A cymbal that swings: the beat, and a late eighth before the next one.
            for place, level in ((0, 0.8 if at % 2 else 0.55), *(((SWING, 0.5),) if at % 2 or way == 1 else ())):
                hit("hats", now + place, level * rng.uniform(0.85, 1.05) * air, 3, pan=0.25, force=0.2)
            return
        if section.like == "tense":
            for k in ((0, 1, 2, 3), (0, 2), (0, 2, 3), (0, 1, 2))[way]:
                hit("hats", now + k / 4, (0.55 if k == 0 else 0.28) * air, 2, pan=0.25, force=0.3)
            return
        fine = 4 if power > 0.62 else 2
        for k in range(fine):
            place = k / fine
            # All of them, or the ones between the beats, or with a rest, or with the accent on the beat.
            if (way == 1 and place not in (0.5, 0.75)) or (way == 2 and place == 0.75 and at % 2 == 0) or (way == 2 and place == 0.25):
                continue
            accent = 0.0 if way == 3 else 0.5
            level = (0.95 if place == accent else 0.5 if place in (0, 0.5) else 0.36) * rng.uniform(0.85, 1.1)
            hit("hats", now + place, level * air, 2.5, pan=0.22 if k % 2 else 0.1, force=0.4 + 0.4 * (place == accent))

    def taikos(self, section, now, at, count, power, way, hit):
        if at == 0:
            hit("taiko", now, 1.0, 2, force=0.5 + 0.4 * power)
        if section.like == "triumph" and self.meter == 4 or section.mood == "chase" and self.meter == 4 and power > 0.55:
            rows = (((1.5, 0.5), (2, 0.68), (3.5, 0.45), (3.75, 0.55)), ((0.75, 0.5), (2.5, 0.68), (3.5, 0.5)), ((1.5, 0.55), (2.25, 0.4), (2.5, 0.6), (3.75, 0.5)), ((2, 0.7), (2.75, 0.45), (3.25, 0.45), (3.5, 0.6)))[way]
            for place, level in rows:
                if int(place) == at and (place < 3 or count % 2):
                    hit("taiko", now + place - at, level, 3, pan=-0.25 if place % 1 else 0.2, force=0.4 + 0.15 * (place == 2))
        elif at == self.meter - 1 and (count + (way == 1)) % 2:
            hit("taiko", now + 0.5, 0.42, 3, pan=0.2, force=0.3)
        elif at == self.meter - 2 and way == 2 and count % 4 == 1:
            hit("taiko", now + 0.5, 0.36, 3, pan=-0.2, force=0.3)

    def tom(self, k):
        return near(self.key[0] + (0, 7, 12, 5)[k % 4], 46)

    def fill(self, section, start, end, level, named=False):
        """Drums that go down, into the next bar. The drums of the section play it, or the ones that it may play."""
        part = next((part for part in ("toms", "taiko") if part in section.parts), None) or next((part for part in (("toms", "taiko") if section.like in ("drive", "triumph") else ("taiko", "toms")) if named or section.may(part)), None)
        steps = int((end - start) * 4)
        for k in range(1 if steps <= 4 else 0, steps if part else 0):
            note = near(self.key[0] + (12, 12, 7, 7, 5, 0, 0, 0)[k * 8 // steps], 48)
            self.put(section, part, start + k / 4, 0.5, note, level * (0.5 + 0.5 * k / steps), 0, named, pan=0.55 - 1.1 * k / steps, force=0.35 + 0.5 * k / steps)

    # ── The tune, and the answers in the pauses ──

    def tune_notes(self, section, start, end, center, bar_zero, way=0):
        """The tune over the chords, between two beats: (beat, beats, note). A phrase starts at its own place. After that,
        each bar starts on the note of its chord that is nearest to the note before it, so the tune can be sung. `way`
        is how it comes this time: from its third bar, with its steps turned over, in another place, or as the second tune."""
        out, last = [], None
        tune = self.tunes[way // 4 % 2]
        skip, turned, up = (0, 2, 0, 3)[way % 4], way % 4 == 2, way % 4 == 3
        for bar in range((end - bar_zero + self.meter - 1) // self.meter):
            first = None
            for at, beats, step, beside in tune[(bar + skip) % len(tune)]:
                beat = bar_zero + bar * self.meter + at
                if not start <= beat < end - 0.45:
                    continue
                chord = self.chord_at(section, beat)
                rungs = sorted({near(note, center) + 12 * octave for note in chord.notes[:3] for octave in (-1, 0, 1, 2)})
                if first is None or first[2] is not chord:
                    if last is None or (first is None and bar % len(tune) == 0):
                        root = min(range(len(rungs)), key=lambda k: (rungs[k] % 12 != chord.root, abs(rungs[k] - (center - 4))))
                        at_rung = root + step + up
                    else:
                        at_rung = min(range(len(rungs)), key=lambda k: (abs(rungs[k] - last) + 12 * (not center - 8 <= rungs[k] <= center + 13), rungs[k]))
                    first = (at_rung, step, chord)
                move = (step - first[1]) * (-1 if turned else 1)
                note = rungs[max(0, min(len(rungs) - 1, first[0] + move))]
                while beside:
                    note += 1 if (beside > 0) != turned else -1
                    if note % 12 in self.scale:
                        beside -= 1 if beside > 0 else -1
                out.append((beat, min(beats, end - beat - 0.15), note))
                last = note
        return out

    def answers(self, section):
        """What plays where the voice does not, and under it a low line of the tune where the music is large."""
        rng = self.rng(section, "answers")
        mood = MOODS[section.mood]
        stop = int(section.end - section.cut)
        for a, b in self.speech.windows:
            first = max(section.start, -int(-(a + 0.08) // self.beat))
            last = min(stop, int((b - 0.12) // self.beat))
            if last - first < 2 or self.seconds(last - first) < 1.1:
                continue
            power = section.power(first)
            whole = section.start + -(-(first - section.start) // self.meter) * self.meter
            voice = next((part for part in ("lead", "solo") if self.plays(section, part, first)), None)
            # One player needs less time than a group: three beats are a phrase of it.
            whole = first if voice == "solo" and last - whole < self.meter and last - first >= 3 else whole
            if voice and last - whole >= (self.meter if voice == "lead" else 3):
                for beat, beats, note in self.tune_notes(section, whole, last, 74 if voice == "lead" else 69, whole, self.sung):
                    self.put(section, voice, beat, beats, note, 1.0, self.late(rng, 6), light=(0.45 + 0.3 * power, 0.55 + 0.3 * power), rise=0.05 if voice == "lead" else 0.09, fall=0.4)
                self.sung += 1
                continue
            if mood.answer == "drone" or a <= 0.01 and section.like == "tense":
                continue
            chord = self.chord_at(section, first)
            # A pause that is too short for the tune gets a run of some notes. A long bow does not play a run.
            part = next((part for part in ("bells" if mood.answer == "lead" else mood.answer, "bells", "keys", "pluck") if part in section.parts), None)
            if part is None:
                continue
            if part == "keys" or last - first >= self.meter and section.like in ("calm", "intimate", "wonder"):
                # A part of the tune, played alone.
                zero = whole if last - whole >= self.meter else first
                part = "keys" if "keys" in section.parts else part
                for beat, beats, note in self.tune_notes(section, zero, min(last, zero + 2 * self.meter), 76 if part == "keys" else 79, zero, self.sung):
                    self.put(section, part, beat, max(beats, 1.5) + 0.8, note, 0.82 * rng.uniform(0.92, 1.05), self.late(rng, 8), force=0.5, pan=0.1)
                self.sung += 1
            else:
                plucked = part in ("pluck", "seq", "mallet", "pizz", "spiccato")
                notes = self.ladder(chord, {"pizz": 64, "spiccato": 64, "mallet": 72}.get(part, 76) if plucked else 79, 4)
                fine = 4 if plucked else 2
                shape = ((0, 1, 2, 3), (3, 1, 2, 0), (0, 2, 1, 3), (2, 3, 1), (1, 0, 2, 3), (3, 2, 1, 0))[self.sung % 6]
                self.sung += 1
                for k, step in enumerate(shape[:int((last - first) * fine)]):
                    self.put(section, part, first + (k + 1) / fine, 2, notes[min(step, len(notes) - 1)], 0.7 + 0.08 * k, self.late(rng, 4), pan=-0.3 + 0.2 * k, force=0.75)
        if "lead" in section.parts and section.energy[1] >= 0.75:
            for k, (a, b) in enumerate(self.speech.phrases):
                first = max(section.start, section.start + -(-(int(a / self.beat) + 1 - section.start) // self.meter) * self.meter)
                last = min(stop, int(b / self.beat))
                for beat, beats, note in self.tune_notes(section, first, last, 60, section.start, k):
                    if beats >= 1 and self.plays(section, "strings", beat):
                        self.put(section, "strings", beat, beats, note, 0.8, light=(0.35, 0.5), rise=0.12, fall=0.4)

    # ── Moments, and what leads into a section ──

    def effect(self, section, name, at, level=1.0, seconds=0.0, notes=(), force=0.7):
        self.play(section, Note(name, at, seconds, 0, level, force=force, notes=notes))

    def accents(self, section, moments):
        """The sound of a moment: what its mood does, or what the plan names."""
        for place in moments:
            # The accent of a moment without a grid belongs to the end of a word or to a picture, so the author names it.
            kind, named = place.given.get("accent", MOODS[section.mood].accent if place.exact or "mark" in place.given else "none"), "accent" in place.given
            at = self.seconds(place.beat) if place.exact else place.spoken
            beat = at / self.beat
            power = section.power(beat)
            chord = self.chord_at(section, beat)
            high = self.ladder(chord, 79, 4)
            play = lambda part, late, seconds, note, level, force: self.play(section, Note(part, at + late, seconds, note, level, force=force), named)
            if kind == "bell":
                for note, level, late in ((high[1], 0.9, 0), (high[0] - 12, 0.5, 0.004)):
                    play("bells", late, 2.5, note, level, 0.6)
            elif kind == "hit":
                for note in harmony.voicing(chord, None, 55, 76, 4):
                    play("spiccato", 0, 0.4, note, 0.6, 1.0)
                if power > 0.2:
                    play("kick", 0, 0.4, 0, 0.9, 0.8)
            elif kind == "taiko":
                play("taiko", 0, 1, 0, 1.0, 0.6)
                for note in (near(chord.bass, 36), near(chord.bass, 48)):
                    play("spiccato", 0, 0.5, note, 0.6, 1.0)
            elif kind == "impact":
                self.effect(section, "impact", at, 0.45 + 0.35 * power, force=0.6)
                self.effect(section, "crash", at, 0.5 * power)
            elif kind == "drop":
                self.effect(section, "drop", at, 0.8)
            elif kind == "snap":
                play("snap", 0, 0.3, 0, 1.0, 0.6)

    def hits(self, section):
        """All the players together, where a section says."""
        for at in section.form.hits:
            beat = at / self.beat
            power, chord = section.power(beat), self.chord_at(section, beat)
            low = near(chord.bass, 36)
            play = lambda part, seconds, note=0, level=1.0, late=0.0, force=0.9: self.play(section, Note(part, at + late, seconds, note, level, force=force), True)
            if section.like in ("tense", "drive", "triumph"):
                for note in (low, low + 12, *harmony.voicing(chord, None, 55, 74, 3)):
                    play("spiccato", 0.5, note, 0.75, force=1.0)
                play("taiko" if section.like == "tense" or section.mood in ("chase", "triumph") else "kick", 1.0, 0, 1.0, force=0.85)
                play("sub", 0.5, low if low < 40 else low - 12, 0.9)
                self.effect(section, "impact", at, 0.35 + 0.4 * power, force=0.6)
            elif section.like == "heist":
                play("snap", 0.3, 0, 1.0)
                play("upright", 0.8, low + 2 if low + 2 in range(28, 45) else low, 1.1)
                for note in harmony.voicing(chord, None, 57, 74, 3):
                    play("pizz", 0.4, note, 0.8)
            else:
                # A quiet section hits with a low note and its chord, and a light over it.
                for k, note in enumerate((low + 5 if low < 33 else low, *harmony.voicing(chord, None, 57, 76, 3))):
                    play("keys" if section.mood not in ("lab",) else "mallet", 2.4, note + (12 if section.mood == "lab" and k == 0 else 0), 0.95, 0.006 * k, force=0.6)
                for note in self.ladder(chord, 79, 2):
                    play("bells", 2.0, note, 0.45, 0.01, force=0.5)

    def lead_in(self, section, before):
        """What leads into a section, and what marks its start. A riser is softer under the voice."""
        at, named = self.seconds(section.start), "into" in section.given
        power = section.power(section.start)
        room = at - self.seconds(before.start) if before else at
        chord = section.slots[0][2]
        notes = tuple(harmony.voicing(chord, None, 57, 74, 4))
        for name in section.lead_in:
            if name in ("riser", "reverse") and room < self.beat:
                continue
            if name == "riser":
                seconds = min(room * 0.8, self.seconds(2 * self.meter) if self.seconds(self.meter) < 2.6 else self.seconds(self.meter), 5.0)
                # A riser is whole beats long, so that it starts where the ear expects a start.
                seconds = max(1, int(seconds / self.beat + 0.01)) * self.beat
                self.effect(section, "riser", at - seconds, (0.5 + 0.5 * power) * (1 - 0.45 * self.speech.busy(at - seconds, seconds)), seconds, tuple(notes[:3]))
            elif name == "reverse":
                seconds = min(room * 0.8, max(1.2, self.seconds(2)), 2.6)
                self.effect(section, "reverse", at - seconds, 0.75, seconds, notes)
            elif name == "fill" and before:
                self.fill(before, section.start - min(2, section.start - before.start), section.start, 0.7, named)
            elif name == "impact":
                # A small step up is a soft blow. The author who names a blow gets all of it.
                size = 1.0 if before is None or named else min(1.0, max(0.35, 3.2 * (power - before.energy[1])))
                self.effect(section, "impact", at, size * (0.35 + 0.65 * power), force=power * size)
                if power > 0.45:
                    self.effect(section, "crash", at, size * (0.4 + 0.6 * power))
                if power > 0.6 and size > 0.6:
                    self.effect(section, "down", at + 0.02, 0.6, 3.0)
            elif name == "drop":
                self.effect(section, "drop", at, 0.5 + 0.5 * power)
            elif name == "bell":
                high = self.ladder(chord, 79, 3)
                for note, level, late in ((high[0], 0.85, 0.0), (high[0] - 12, 0.5, 0.01)):
                    self.play(section, Note("bells", at + late, 3, note, level, force=0.5), named)
            elif name == "taiko":
                self.play(section, Note("taiko", at, 1, 0, 1.0, force=0.6), named)

    def ending(self, section):
        """The last chord: the home of the key, and time to hear it go."""
        beat, at = section.end, self.seconds(section.end)
        seconds = min(6.0, max(0.8, self.total - at - 0.35))
        power = section.energy[1]
        chord = section.home
        put = lambda part, note=0, level=1.0, late=0.0, **how: self.play(section, Note(part, at + late, seconds, note, level, **how))
        has = lambda part: part in section.parts
        glow = (self.light(section, beat - 1, 0.1), 0.1)
        strong = power >= 0.55
        for part, low, high, count in (("pad", 57, 77, 4), ("strings", 62, 84, 3), ("choir", 60, 79, 3), ("horns", 50, 66, 3), ("shimmer", 74, 93, 3)):
            if has(part) and (section.parts[part] <= power):
                for note in harmony.voicing(chord, self.before.get(part) if len(self.before.get(part) or ()) == count else None, low, high, count):
                    put(part, note, 0.95, light=glow, rise=0.04 if strong else 0.3, fall=0.4)
        if has("strings") and section.parts["strings"] <= power:
            put("strings", near(chord.root, 50), 1.0, light=glow, rise=0.1, fall=0.4)
        if has("drone"):
            for note in (near(chord.root, 37), near(chord.root, 37) + 12, near(chord.root, 37) + 7):
                put("drone", note, 0.8, light=glow, rise=0.1, fall=0.5)
        if any(map(has, ("sub", "bass", "pulse", "upright", "drone"))):
            # A bass that plucks cannot hold the last chord, so the sub does, where it may play.
            put("sub" if section.may("sub") else "bass", near(chord.root, 33), 1.0, rise=0.03, fall=0.5)
        if has("keys"):
            for k, note in enumerate((near(chord.root, 38), near(chord.root, 50), *harmony.voicing(chord, None, 57, 74, 3))):
                put("keys", note, 0.8, 0.03 * k, force=0.4)
        plucked = next(filter(has, ("pluck", "mallet", "pizz", "seq")), None)
        if plucked and not any(map(has, ("pad", "strings", "keys", "choir", "horns"))):
            for k, note in enumerate(self.ladder(chord, 62, 5)):
                put(plucked, note, 0.9, 0.03 * k, pan=-0.3 + 0.15 * k, force=0.5)
        if has("bells"):
            for k, note in enumerate(self.ladder(chord, 74, 4)):
                put("bells", note, 0.6 + 0.08 * k, 0.25 * self.beat * k, pan=-0.3 + 0.2 * k, force=0.5)
        if strong:
            for part in filter(has, ("kick", "taiko")):
                put(part, force=0.8)
            if (has("taiko") or has("kick")) and section.mood not in SOFT:
                self.effect(section, "impact", at, 0.3 + 0.5 * power, force=0.6)
                self.effect(section, "crash", at, 0.3 + 0.5 * power)

    def compose(self):
        for k, section in enumerate(self.sections):
            before = self.sections[k - 1] if k else None
            for part in (self.pad, self.choir, self.air, self.shimmer, self.strings, self.horns, self.sub, self.bass, self.pulse, self.upright, self.pluck, self.mallet, self.pizz, self.seq, self.ping, self.spiccato, self.keys, self.bells):
                part(section)
            if "drone" in section.parts:
                self.drone(section)
            self.drums(section)
            self.answers(section)
            # A moment before the first section has the chord and the key of that section.
            first, last = section.start if k else 0, self.sections[k + 1].start if k + 1 < len(self.sections) else 10 ** 9
            self.accents(section, [m for m in self.moments if first <= m.beat < last and not (m.exact and m.beat == section.start and section.lead_in and "accent" not in m.given)])
            self.lead_in(section, before)
            self.hits(section)
            if k == len(self.sections) - 1:
                self.ending(section)
        return self.notes


def slots_of(section, meter, home=None):
    """The chords of a section on its beats. A short rest at the end stays on the chord before it. With `home`, the
    last chord is the one that leads home."""
    out, beat, k = [], section.start, 0
    while beat < section.end:
        size = min(section.size, section.end - beat)
        if out and size < max(2, meter / 2):
            out[-1] = (out[-1][0], out[-1][1] + size, out[-1][2])
        else:
            row = section.other if k // len(section.chosen) % 4 == 2 else section.chosen
            out.append((beat, size, row[k % len(row)]))
        beat += size
        k += 1
    if home is not None and len(out) > 1 and out[-1][2].root == home.root:
        out[-1] = (*out[-1][:2], section.leads)
    return out


def last_chord(section, line, beat, meter, last_word):
    """The beat of the last chord: a bar line after the last word that leaves the chord time to ring, or the beat
    that is nearest to that."""
    ring = min(3.6, max(2.2, meter * beat))
    latest = int((line.total - ring) // beat)
    bars = [at for at in range(section.start + meter, latest + 1, meter) if at * beat >= last_word + 0.1]
    if bars:
        return bars[-1]
    latest = int((line.total - 1.4) // beat)
    after = int(-(-(last_word + 0.1) // beat))
    return max(section.start + 1, after if after <= latest else latest)


def arc(k, count, mood):
    """The energy that a film without sections of its own gets, beside the energy of its mood: it starts low, rises from
    scene to scene, steps back before the last one, and ends high. A quiet mood moves less, and so does a film of two scenes."""
    if count < 2:
        return 0.0
    move = -0.22 + 0.38 * k / (count - 1) if k < count - 1 else 0.20
    return (move - 0.18 * (k == count - 2 and count > 3) - 0.08 * (k == 1 and count > 4)) * (0.6 if mood in ("calm", "intimate") else 1.0) * min(1.0, (count - 1) / 3)


SOFT = ("heart", "night")


def arrange(plan, score, line, seed, speech, marks=None, moments=()):
    """The sections of a score: their chords, their parts, and how one leads into the next."""
    key = harmony.key_of(plan["key"])
    beat, meter = 60.0 / plan["tempo"], plan["meter"]
    last_word = max(b.start + b.take["words"][-1]["end"] if b.take["words"] else b.voice_end for b in line.beats)
    sections = []
    for k, place in enumerate(score.sections):
        given = place.given
        name = given.get("mood", plan["mood"])
        mood = MOODS[name]
        energy = given.get("energy", mood.energy + arc(k, len(score.sections), name) if plan["arc"] else mood.energy)
        energy = (float(energy[0]), float(energy[1])) if isinstance(energy, list) else (min(1.0, max(0.0, float(energy))),) * 2
        # Two sections of one mood take turns with its progressions. The seed says which one is first.
        own = mood.minor if key[1] is harmony.MINOR else mood.chords
        turn = random.Random(f"{seed}/{name}").randrange(len(own)) + sum(section.mood == name for section in sections)
        chosen, other = (harmony.chords(given.get("chords", own[(turn + more) % len(own)]), key) for more in (0, 1))
        bars = given.get("bars") or max(1, round(mood.seconds / (meter * beat)))
        parts = dict(mood.enters)
        if "instruments" in given:
            parts = {part: 0 for part in given["instruments"]}
        parts |= {part: 0 for part in given.get("add", [])}
        for part in given.get("without", []):
            parts.pop(part, None)
        end = score.ends[k] if score.ends[k] is not None else int(line.total // beat)
        sections.append(Section(k, place.label, place.beat, end, name, energy, chosen, other, bars * meter, parts, float(given.get("level", 0)), (), given))
    final = sections[-1]
    if score.ends[-1] is None:
        final.end = last_chord(final, line, beat, meter, last_word)
    minor = key[1] is harmony.MINOR
    # A key that is minor ends on its major chord where the music is large, as a bright end of a dark piece does.
    home = "I" if not minor else ("I" if final.mood == "triumph" else "i")
    final.home = harmony.chord(home, key)
    final.leads = harmony.chord("V", key) if "chords" not in final.given else harmony.chord("Vsus4", key)
    for k, section in enumerate(sections):
        before = sections[k - 1] if k else None
        section.slots = slots_of(section, meter, final.home if section is final and "chords" not in section.given else None)
        if before is None:
            section.lead_in = tuple(given_into(section.given) or ())
            continue
        rise = section.energy[0] - before.energy[1]
        gap = section.start > before.end
        mark = "taiko" if section.mood == "tense" or section.mood == "chase" else "bell"
        # Two sections that are as strong as each other do not always meet in the same way.
        even = random.Random(f"{seed}/{k}/into").choice((("reverse", mark), (mark,), ("reverse", mark), ("fill", mark) if "kick" in before.parts and before.energy[1] >= 0.45 else ("reverse",)))
        # Drums lead into a section only where one of the two has drums. A quiet film has none.
        drums = any(part in own.parts and own.parts[part] <= max(own.energy) + 0.05 for own in (before, section) for part in ("toms", "taiko"))
        # A heart and a night have no blows. What is strong in them comes up by itself.
        soft = section.mood in SOFT
        automatic = (("riser", "bell") if soft else ("riser", "fill", "impact", "drop") if drums else ("riser", "impact", "drop")) if rise >= 0.3 and not gap else (("reverse", "bell") if soft else ("reverse", "impact")) if rise >= 0.14 else even if rise > -0.12 else ("drop",) if section.like == "tense" and before.energy[1] > 0.5 else (mark,)
        section.lead_in = given_into(section.given, automatic if section.parts else ())
        before.swell = rise >= 0.14
        if "impact" in section.lead_in:
            section.blow = min(1.0, section.energy[0] + 0.1)
            length = section.start - before.start
            if rise >= 0.3 and not gap and length >= 2 * meter:
                before.cut = 1.0 if rise >= 0.5 and beat < 0.75 else 0.5
    for k, section in enumerate(sections):
        following = sections[k + 1] if k + 1 < len(sections) else None
        section.form = forms.shape(section, following, speech, beat, random.Random(f"{seed}/{k}/form"))
    places_in(sections, beat, meter, line, marks, [time for time, _ in moments])
    hush(sections, moments, speech, beat)
    return sections


def hush(sections, moments, speech, beat):
    """The room before each impact: of a section that comes in with one, and of a moment that names one. All the music
    steps back, also what leads to the blow."""
    found = []
    # What it leaves before it: a blow of the plan, and no bell.
    blows = [*blows_of(sections, beat), *(time for time, given in moments if given.get("accent") in ("impact", "hit", "taiko", "drop"))]
    for before, section in zip(sections, sections[1:]):
        if "impact" in section.lead_in and before.given.get("arc") is not False:
            found.append((section.start * beat, section))
    for time, given in moments:
        own = [section for section in sections if section.start * beat <= time + 0.05 < section.end * beat]
        if given.get("accent") == "impact" and own and own[0].given.get("arc") is not False:
            found.append((time, own[0]))
    for time, section in found:
        row = forms.hush(time, max((blow for blow in blows if blow < time - 0.05), default=-9.0), speech)
        if row is not None:
            section.form.hushes.append(row)


def places(entry, section, line, marks):
    """The times of a place that a section names, in seconds: a word or a beat of the voice, or each mark of the picture
    with that name."""
    if "mark" in entry:
        return [mark["time"] for mark in marks or () if mark["name"] == entry["mark"] and entry.get("scene", mark["scene"]) == mark["scene"]]
    beat = line.beat(entry.get("scene", section.given.get("scene")), entry.get("beat", section.given.get("beat", 0) if "scene" not in entry else 0))
    return [beat.start + tempo.offset_of(entry, beat.take)]


def inside(section, name, beat, line, marks):
    """The places of one list of a section that are in it: (time, what the plan gives). A place outside of it is a mistake
    of the plan, and it stops the build: what it asks for would not be there, and nobody would know."""
    start, end, out = section.start * beat, section.end * beat, []
    # The music of a section starts on a beat near its place, so the place itself can be half a beat away.
    near_by = 0.5 * beat + 0.05
    for index, entry in enumerate(section.given.get(name, ())):
        times = places(entry, section, line, marks)
        mine = [time for time in times if start - near_by <= time < end + near_by]
        if not mine:
            what = f'the mark "{entry["mark"]}"' if "mark" in entry else f'the word "{entry["word"]}"' if "word" in entry else "the place"
            where = f"is at {times[0]:.2f} s" if times else f'is not in the scene "{entry.get("scene")}"'
            raise Misplaced(f"sections[{section.index}].{name}[{index}]: {what} {where}, and the section is from {start:.2f} to {end:.2f} s. Name it in the section where it is")
        out += [(time, entry) for time in mine]
    return sorted(out, key=lambda row: row[0])


def blows_of(sections, beat):
    """The blows of the sections: their hits, those of their stops, and the start of one that comes in with a blow."""
    return [*(time for section in sections for time in section.form.hits), *(section.start * beat for section in sections if section.blow > 0.3)]


def places_in(sections, beat, meter, line, marks, accents):
    """The rests, the stops and the hits that a plan names. They are at their own time: the voice and the picture do not wait."""
    stops = [(time, entry, section) for section in sections for time, entry in inside(section, "stops", beat, line, marks)]
    for section in sections:
        section.form.hits = [time for time, _ in inside(section, "hits", beat, line, marks)]
    for time, _, section in stops:
        section.form.hits.append(time)
    # Every blow that the plan asks for: those, its moments, and the start of a section that comes in with one.
    blows = [*blows_of(sections, beat), *accents]
    for time, entry, section in sorted(stops, key=lambda row: row[0]):
        # A stop leaves the blow before it: the silence starts when that blow has spoken.
        last = max((blow for blow in blows if blow < time - 0.02), default=-9.0)
        begin = max(0.0, time - entry.get("seconds", min(1.4, max(0.6, beat))), last + min(0.45, 0.6 * (time - last)))
        if time - begin < 0.12:
            continue
        section.form.stops.append((begin, time))
        # The silence of a stop at the start of a section is in the music of the section before it too.
        for own in sections:
            if own.start * beat < time and begin < own.end * beat:
                own.form.rests.append((max(own.start, begin / beat), min(own.end, time / beat), True))
    for section in sections:
        for time, entry in inside(section, "rests", beat, line, marks):
            until = min(section.end * beat, time + entry.get("seconds", (2 if meter * beat < 2.2 else 1) * meter * beat))
            # It comes back on a blow, or slowly.
            hard = any(abs(blow - until) < 0.35 for blow in blows)
            section.form.rests.append((time / beat, until / beat, hard))
            if not hard:
                section.form.breaths.append((time, time + 0.3, until, until + forms.EASY, forms.REST))


def given_into(given, automatic=()):
    if "into" not in given:
        return tuple(automatic)
    return tuple(given["into"]) if isinstance(given["into"], list) else () if given["into"] == "none" else (given["into"],)


def compose(plan, score, line, seed, marks=None):
    """The sections of a score and the notes of each one. `marks` are the marks of the picture, for a plan that names some."""
    speech = Speech(line.beats, line.total)
    moments = [moment for moment in score.moments if moment]
    for index, given in enumerate(plan["moments"]):
        for mark in (marks or ()) if "mark" in given else ():
            if mark["name"] == given["mark"] and given.get("scene", mark["scene"]) == mark["scene"]:
                moments.append(tempo.Place(f"moments[{index}]", f'mark "{given["mark"]}"', mark["time"], round(mark["time"] * plan["tempo"] / 60), 0.0, given, False))
    beat = 60.0 / plan["tempo"]
    sections = arrange(plan, score, line, seed, speech, marks, [(moment.beat * beat if moment.exact else moment.spoken, moment.given) for moment in moments])
    notes = Composer(plan, sections, moments, speech, line.total, seed).compose()
    return sections, notes, speech
