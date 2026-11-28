"""Compose a score: from a plan on the beats of a narration to the notes of each instrument.

Nothing here makes a sound. A note has a part, a time, a length, a pitch and a level, and desk.py plays it. The same
plan, timing and seed give the same notes. A part draws its chances from the seed, its section and its name, so a
change of one section does not change the chances of the others.

The rule for the voice: the parts that stay (pad, bass, drums) keep one level in a section, so nothing swells between
two sentences. What moves in the range of a voice (a tune, a run, a bright layer) plays only in a pause that is long
enough to hear it, and what plays on under the voice plays softer and darker."""
import random
from dataclasses import dataclass, field

import harmony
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


MOODS = {
    "calm": Mood(0.3, {"pad": 0, "keys": 0.1, "sub": 0.15, "pluck": 0.35, "strings": 0.5, "shaker": 0.55, "kick": 0.65, "snap": 0.75, "choir": 0.8, "bells": 0},
                 ("drift", "I iii7 IVmaj7 Vsus4", "vi7 IVmaj7 Iadd9 iii7"), ("drift", "i7 VII VImaj7 III", "VImaj7 III VII i7"), 4.0, "keys", "bell", 0.1),
    "intimate": Mood(0.25, {"keys": 0, "pad": 0.12, "sub": 0.3, "strings": 0.4, "snap": 0.7, "shaker": 0.8, "kick": 0.85, "bells": 0.2},
                     ("vow", "IVmaj7 I vi7 V", "I V vi7 IVmaj7"), ("vow", "i VI III VII", "iv7 i VImaj7 VII"), 3.6, "keys", "bell", 0.15),
    "wonder": Mood(0.45, {"pad": 0, "pluck": 0.15, "bells": 0.1, "sub": 0.2, "choir": 0.4, "keys": 0.3, "strings": 0.5, "kick": 0.6, "shaker": 0.6, "snap": 0.7, "taiko": 0.8, "hats": 0.8, "lead": 0.75},
                   ("open", "Iadd9 iii7 IVmaj7 V", "vi7 IVmaj7 Iadd9 V", "IVmaj7 V vi7 Iadd9"), ("open", "VImaj7 VII i7 IIIadd9", "i7 III VImaj7 VII"), 3.2, "bells", "bell"),
    "tense": Mood(0.4, {"drone": 0, "tick": 0.15, "kick": 0.2, "bass": 0.3, "spiccato": 0.38, "taiko": 0.45, "toms": 0.6, "strings": 0.6, "hats": 0.7, "horns": 0.8},
                  ("shadow", "vi iii IV vi", "vi IV ii iii"), ("shadow", "i v VI iv", "i VI iv v"), 4.0, "drone", "taiko", 0.25),
    "drive": Mood(0.6, {"pluck": 0, "pad": 0.1, "bass": 0.15, "kick": 0.2, "hats": 0.35, "clap": 0.35, "spiccato": 0.5, "shaker": 0.5, "strings": 0.65, "toms": 0.7, "horns": 0.85, "lead": 0.75},
                  ("epic", "I V vi IV", "vi V IV V"), ("epic", "i III VII VI", "i VII VI VII"), 2.4, "pluck", "hit"),
    "triumph": Mood(0.9, {"pad": 0, "strings": 0, "sub": 0, "bells": 0, "bass": 0.2, "pluck": 0.25, "kick": 0.3, "choir": 0.4, "clap": 0.45, "taiko": 0.45, "hats": 0.5, "horns": 0.5, "shaker": 0.6, "lead": 0.6, "toms": 0.7},
                    ("anthem", "I IV vi V", "IV V vi I"), ("rise", "VI III VII i", "VI VII i III"), 2.4, "lead", "impact"),
}
PARTS = ("pad", "drone", "strings", "spiccato", "choir", "horns", "lead", "keys", "pluck", "bells", "bass", "sub", "kick", "clap", "snap", "hats", "shaker", "toms", "taiko", "tick")
DRUMS = ("kick", "clap", "snap", "hats", "shaker", "toms", "taiko", "tick")
EFFECTS = ("riser", "reverse", "impact", "drop", "down", "crash")
# What a sound that stays does not do in the break before a blow, so that the blow has silence to land in.
BREAKS = ("bass", "pluck", "spiccato", "keys", "bells", "lead", *DRUMS)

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
RUNS = [(0, 2, 1, 3, 2, 4, 3, 1), (0, 1, 2, 4, 3, 2, 1, 2), (0, 3, 1, 4, 2, 3, 1, 2), (0, 2, 4, 3, 1, 3, 2, 4)]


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

    def power(self, beat):
        a, b = self.energy
        return a + (b - a) * min(1.0, max(0.0, (beat - self.start) / max(1, self.end - self.start)))


class Speech:
    """Where the voice speaks. A pause that is shorter than `pause` is a part of the speech around it."""

    def __init__(self, beats, total, pause=PAUSE):
        self.total, self.phrases = total, []
        for a, b in sorted((beat.start + word["start"], beat.start + word["end"]) for beat in beats for word in beat.take["words"]):
            if self.phrases and a - self.phrases[-1][1] < pause:
                self.phrases[-1][1] = max(b, self.phrases[-1][1])
            else:
                self.phrases.append([a, b])
        edges = [0.0, *(edge for a, b in self.phrases for edge in (a, b)), total]
        self.windows = [(a, b) for a, b in zip(edges[::2], edges[1::2]) if b - a > 0.6]

    def busy(self, at, seconds=0.0):
        """How much of a time is under the voice, from 0 to 1. A word covers a little more than its sound."""
        seconds = max(seconds, 0.05)
        return min(1.0, sum(max(0.0, min(at + seconds, b + 0.12) - max(at, a - 0.12)) for a, b in self.phrases) / seconds)


class Composer:
    def __init__(self, plan, sections, moments, speech, total, seed):
        self.beat, self.meter = 60.0 / plan["tempo"], plan["meter"]
        self.key, self.speech, self.total, self.seed = harmony.key_of(plan["key"]), speech, total, seed
        self.sections, self.moments = sections, moments
        self.notes = [[] for _ in sections]
        self.before = {}
        self.tune = random.Random(f"{seed}/tune").choice(TUNES[self.meter])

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
        long = bars >= 8
        if bars >= 16:
            # Every second eight bars of a long section have less in them, as a verse does.
            power -= 0.07 * ((beat - section.start) // (8 * self.meter) % 2)
        if long and not section.blow and beat - section.start < 4 * self.meter:
            power -= 0.11
        if long and section.swell and section.end - beat <= 4 * self.meter:
            power += 0.1
        return power >= section.parts[part]

    def put(self, section, part, beat, beats, note=0, level=1.0, shift=0.0, **how):
        """Add a note. A note in the break before a blow is not played, and one that reaches into it stops there."""
        last = section.end - section.cut
        if part in BREAKS and beat >= last - 1e-6:
            return
        seconds = self.seconds(min(beats, section.end - beat + (0 if part in BREAKS else 0.05)))
        if beat + beats > last and section.cut and part not in EFFECTS:
            seconds = self.seconds(max(0.1, last - beat))
            how["fall"] = min(how.get("fall") or 0.3, 0.3)
        self.notes[section.index].append(Note(part, max(0.0, self.seconds(beat) + shift), max(0.04, seconds), note, level, **how))

    def bars(self, section):
        beat = section.start
        while beat < section.end:
            yield beat, min(self.meter, section.end - beat)
            beat += self.meter

    def chord_at(self, section, beat):
        for start, beats, chord in section.slots:
            if start <= beat < start + beats:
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
        for _, _, chord in active:
            before = harmony.voicing(chord, before, low, high, count)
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
        bright = section.mood in ("wonder", "triumph")
        self.held(section, "pad", 55 if bright else 53, 76 if bright else 73, 4, rise=0.75 if section.energy[0] < 0.5 else 0.35)
        # One low voice under the chord: without it, there is nothing between the bass and the middle.
        last = 48
        for beat, beats, chord in section.slots:
            if self.plays(section, "pad", beat):
                last = near(chord.bass, (last + 49) // 2)
                self.put(section, "pad", beat, beats, last, 0.85, light=(0.1, 0.15), rise=0.05 if section.blow > 0.3 and beat == section.start else 0.5, fall=0.8)

    def choir(self, section):
        self.held(section, "choir", 60, 79, 3, rise=0.7, fall=1.2)

    def strings(self, section):
        """High strings on the chord, and a cello line that moves once in a bar."""
        tense = section.mood == "tense"
        if section.mood != "intimate" and section.mood != "calm":
            self.held(section, "strings", 62 if not tense else 69, 84 if not tense else 86, 3, level=0.9, rise=0.45, fall=0.7)
        last = None
        for beat, beats, chord in section.slots:
            if not self.plays(section, "strings", beat):
                continue
            steps = [chord.bass, chord.notes[1], chord.notes[-1]] if beats >= 2 * self.meter else [chord.bass, chord.notes[1]] if beats >= self.meter else [chord.bass]
            size = beats / len(steps)
            for k, note in enumerate(steps):
                pitch = near(note, last if last is not None else 50)
                pitch = pitch + 12 if pitch < 45 else pitch - 12 if pitch > 58 else pitch
                self.put(section, "strings", beat + k * size, size, pitch, 1.0, light=(self.light(section, beat), self.light(section, beat, 0.12)), rise=0.22, fall=0.5)
                last = pitch

    def horns(self, section):
        last = None
        for beat, beats, chord in section.slots:
            if not self.plays(section, "horns", beat):
                continue
            row = harmony.voicing(chord, last, 50, 66, 3)
            last = row
            size = self.meter
            for at in range(0, beats, size):
                push = section.power(beat) > 0.8 and at + size < beats
                for note in row:
                    self.put(section, "horns", beat + at, min(size, beats - at) - (0.5 if push else 0.1), note, 0.9, light=(0.35 + 0.4 * section.power(beat), 0.25 + 0.2 * section.power(beat)), rise=0.07 if at or section.blow else 0.16, fall=0.35)

    def drone(self, section):
        tonic = self.key[0] if section.mood != "tense" or self.key[1] is harmony.MINOR else section.chosen[0].root
        low = near(tonic, 37)
        length = section.end - section.start
        for at in range(0, length, 8 * self.meter):
            beats = min(8 * self.meter, length - at)
            for note, level in ((low, 1.0), (low + 7, 0.6), (low + 12, 0.75), (low + 19, 0.4), (low + 24, 0.32)):
                self.put(section, "drone", section.start + at, beats, note, level, light=(self.light(section, section.start + at), self.light(section, section.start + at + beats, 0.1)), rise=0.05 if section.blow > 0.5 and not at else 1.2, fall=1.6)
        # One thin high note of strings, far away.
        if "strings" in section.parts and section.energy[1] < section.parts["strings"]:
            for at in range(self.meter if length >= 4 * self.meter else 0, length, 8 * self.meter):
                beats = min(8 * self.meter, length - at)
                self.put(section, "strings", section.start + at, beats, near(tonic + 7, 81), 0.8, light=(0.1, 0.35), rise=2.0, fall=1.6)
        # A half step over the fifth that comes and goes: nothing is said, and nothing is safe.
        rng = self.rng(section, "dread")
        for beat, beats in self.bars(section):
            if (beat - section.start) // self.meter % 4 == 2 and section.power(beat) > 0.25:
                self.put(section, "drone", beat + rng.choice((0, 1)), beats * 1.6, low + 20, 0.22, light=(0.1, 0.3), rise=1.1, fall=1.2)

    def sub(self, section):
        for beat, beats, chord in section.slots:
            if self.plays(section, "sub", beat):
                self.put(section, "sub", beat, beats, near(chord.bass, 33), 1.0, rise=0.04 if section.blow and beat == section.start else 0.12, fall=0.22)

    # ── What moves ──

    def bass(self, section):
        rng = self.rng(section, "bass")
        for beat, beats, chord in section.slots:
            low = near(chord.bass, 35)
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "bass", now):
                    continue
                power = section.power(now)
                bar = at % self.meter
                turn = at == beats - 1 and beats >= self.meter
                if section.mood == "tense":
                    for k in range(2):
                        self.put(section, "bass", now + k / 2, 0.42, near(section.chosen[0].root, 35) if rng.random() < 0.9 else low, (0.95 if bar == 0 and not k else 0.72) * rng.uniform(0.93, 1.05), force=0.2 + 0.3 * power)
                elif section.mood in ("drive", "triumph"):
                    for k in range(2):
                        up = 12 if turn and k and power > 0.45 else 7 if bar == self.meter - 2 and k and rng.random() < 0.35 else 0
                        self.put(section, "bass", now + k / 2, 0.44, low + up, ((1.0 if bar == 0 else 0.9) if not k else 0.74) * rng.uniform(0.93, 1.05), force=0.35 + 0.5 * power)
                elif bar == 0 or (bar == self.meter - 1 and rng.random() < 0.4 + 0.3 * power):
                    self.put(section, "bass", now, 0.9 if bar else self.meter - 1.2, low if bar == 0 else low + 7 - 12 * (low > 36), 0.95 if bar == 0 else 0.7, force=0.2 + 0.3 * power)

    def ladder(self, chord, center, count):
        """The notes of a chord from a place up, for a run."""
        root = near(chord.root, center)
        steps = [root + 12 * octave + step for octave in range(-1, 4) for step in chord.ladder]
        start = min(range(len(steps)), key=lambda k: abs(steps[k] - center))
        return steps[start:start + count]

    def pluck(self, section):
        """An arpeggio. Under the voice it keeps its rhythm, and loses its edge and its top."""
        rng = self.rng(section, "pluck")
        drive = section.mood in ("drive", "triumph")
        run = rng.choice(RUNS)
        other = rng.choice([r for r in RUNS if r is not run])
        accents = (0, 3, 6, 8, 11, 14) if drive else (0, 4, 8, 12)
        for beat, beats, chord in section.slots:
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "pluck", now):
                    continue
                power = section.power(now)
                fine = 4 if power >= (0.5 if drive else 0.6) else 2
                center = 64 if drive else 69 if section.mood == "wonder" else 62
                notes = self.ladder(chord, center, 6)
                phrase = (now - section.start) // (4 * self.meter)
                order = other if phrase % 3 == 2 else run
                for k in range(fine):
                    place = (at % self.meter) * fine + k
                    time = now + k / fine
                    busy = self.speech.busy(self.seconds(time), self.beat)
                    if busy < 0.5 and fine == 2 and section.mood == "wonder" and rng.random() < 0.12:
                        continue
                    strong = place * (4 // fine) % 16 in accents
                    index = order[place % 8] + (1 if place >= 8 and not drive else 0)
                    note = notes[min(index, len(notes) - 1)]
                    level = (1.0 if strong else 0.66) * rng.uniform(0.86, 1.08) * (1 - 0.26 * busy)
                    force = min(1.0, max(0.05, (0.2 + 0.65 * power) * (1 if strong else 0.75) - 0.2 * busy))
                    self.put(section, "pluck", time, 0.6 if fine == 2 else 0.4, note, level, self.late(rng, 4), pan=0.5 * (1 if place % 2 else -1) * rng.uniform(0.6, 1), force=round(force * 4) / 4)

    def spiccato(self, section):
        rng = self.rng(section, "spiccato")
        tense = section.mood == "tense"
        accents = (0, 3, 6) if self.meter == 4 else (0, 3)
        for beat, beats, chord in section.slots:
            root = near(section.chosen[0].root if tense else chord.bass, 48)
            fifth = near(chord.notes[-1] if len(chord.notes) < 4 else chord.notes[3], 55)
            for at in range(beats):
                now = beat + at
                if not self.plays(section, "spiccato", now):
                    continue
                power = section.power(now)
                fine = 4 if power > 0.8 else 2
                grow = 0.72 + 0.28 * (((now - section.start) % (4 * self.meter)) / (4 * self.meter))
                for k in range(fine):
                    half = (at % self.meter) * 2 + k * 2 / fine
                    strong = half in accents
                    busy = self.speech.busy(self.seconds(now + k / fine), self.beat)
                    level = (1.0 if strong else 0.58 if half == int(half) else 0.42) * grow * rng.uniform(0.88, 1.06) * (1 - 0.22 * busy)
                    row = (root, root + 12) if strong else (root if tense else fifth,)
                    for note in row:
                        self.put(section, "spiccato", now + k / fine, 0.3, note, level * (0.8 if len(row) > 1 else 1), self.late(rng, 5), force=round(min(1, 0.25 + 0.6 * power) * (1 if strong else 0.7) * 4) / 4)

    def keys(self, section):
        """A piano. A low note, and the chord in the order that a hand finds it."""
        rng = self.rng(section, "keys")
        last = None
        for beat, beats, chord in section.slots:
            row = harmony.voicing(chord, last, 57, 74, 4)
            last = row
            for at in range(0, beats, self.meter):
                now = beat + at
                if not self.plays(section, "keys", now):
                    continue
                size = min(self.meter, beats - at)
                power = section.power(now)
                ring = size + 0.4
                low = near(chord.bass, 43 if at == 0 else 45)
                # A player leans into the middle of a phrase, and lets its end go.
                lean = 0.86 + 0.16 * ((now - section.start) % (4 * self.meter)) / (4 * self.meter) if (now - section.start) // self.meter % 4 < 3 else 0.84
                soft = lambda level: level * lean * rng.uniform(0.82, 1.1)
                self.put(section, "keys", now, ring, low, soft(0.85), self.late(rng, 6), force=0.4)
                if section.mood in ("wonder", "drive", "triumph"):
                    for k, note in enumerate(row):
                        self.put(section, "keys", now, ring, note, soft(0.6), self.late(rng, 4) + 0.012 * k, force=0.35 + 0.3 * power)
                    continue
                shape = rng.choice(((0, 1, 2, 3, 2, 1), (0, 2, 1, 3, 1, 2), (1, 2, 3, 2, 1, 2), (0, 1, 3, 2, 3, 1)))
                places = [0.5 * k for k in range(1, 2 * size)]
                for k, place in enumerate(places):
                    time = now + place
                    busy = self.speech.busy(self.seconds(time), self.beat)
                    keep = 0.5 + 0.4 * power + (0.28 if place == int(place) else 0) - (0.1 * busy if section.mood == "intimate" else 0)
                    if rng.random() > keep:
                        continue
                    self.put(section, "keys", time, size - place + 0.6, row[shape[k % 6]], soft(0.62 if place == int(place) else 0.5), self.late(rng, 9), force=0.3 + 0.2 * power)

    def bells(self, section):
        """Small lights over the chord. More of them where the voice is silent."""
        rng = self.rng(section, "bells")
        if section.mood not in ("wonder", "triumph"):
            return
        for beat, beats in self.bars(section):
            if not self.plays(section, "bells", beat):
                continue
            chord = self.chord_at(section, beat)
            notes = self.ladder(chord, 79, 5)
            for k in range(2 * beats):
                time = beat + k / 2
                busy = self.speech.busy(self.seconds(time), self.beat)
                if rng.random() < (0.05 if busy > 0.5 else 0.22):
                    self.put(section, "bells", time, 2, rng.choice(notes), rng.uniform(0.4, 0.75), self.late(rng, 5), pan=rng.uniform(-0.6, 0.6), force=0.5)

    # ── Drums ──

    def drums(self, section):
        rng = self.rng(section, "drums")
        on = lambda part, beat: self.plays(section, part, beat)
        hit = lambda part, beat, level, spread=2.0, note=0, **how: self.put(section, part, beat, 0.5, note, level, self.late(rng, spread), **how)
        mood, meter = section.mood, self.meter
        for beat, beats in self.bars(section):
            power = section.power(beat)
            count = (beat - section.start) // meter
            ending = beat + meter >= section.end or count % 4 == 3
            closing = beat + meter >= section.end
            busy = self.speech.busy(self.seconds(beat), self.beat * beats)
            air = 1 - 0.2 * busy
            for at in range(beats):
                now = beat + at
                middle = at == meter // 2 if meter == 4 else False
                if on("kick", now):
                    if mood == "tense":
                        if at % 2 == 0 and meter == 4 or at == 0:
                            hit("kick", now, 0.72, 1, force=0.3)
                            hit("kick", now + 0.5, 0.45, 1, force=0.2)
                    elif mood in ("drive", "triumph") and meter == 3:
                        if at == 0:
                            hit("kick", now, 1.0, 0.6, force=0.5 + 0.4 * power)
                        elif at == 2 and power > 0.6:
                            hit("kick", now + 0.5, 0.6, 1, force=0.5)
                    elif mood in ("drive", "triumph") and (power >= 0.5 or at in (0, meter // 2)):
                        hit("kick", now, 1.0 if at == 0 else 0.9, 0.6, force=0.5 + 0.4 * power)
                        if power > 0.75 and at == meter - 1 and count % 2:
                            hit("kick", now + 0.75, 0.6, 1, force=0.5)
                    elif mood not in ("drive", "triumph") and (at == 0 or (meter == 4 and at == 2 and power > 0.7)):
                        hit("kick", now, 0.75, 1, force=0.3)
                        if at == 2 or (power > 0.75 and meter == 4 and at == 0):
                            hit("kick", now + 0.5, 0.4, 1, force=0.2)
                back = at in (1, 3) if meter == 4 and mood in ("drive", "triumph") else at == 2
                if on("clap", now) and back:
                    hit("clap", now, 0.95 * air, 2, force=0.5 + 0.4 * power)
                if on("snap", now) and (at == 2 or (meter == 4 and mood == "intimate" and at == 1 and count % 2)):
                    hit("snap", now, 0.8 * air, 4)
                if on("tick", now):
                    for k in range(2):
                        hit("tick", now + k / 2, (0.8 if at == 0 and not k else 0.5) * air, 1.5, pan=0.35 * (-1) ** k)
                if on("hats", now):
                    if mood == "tense":
                        for k in range(4):
                            hit("hats", now + k / 4, (0.55 if k == 0 else 0.28) * air, 2, pan=0.25, force=0.3)
                    else:
                        fine = 4 if power > 0.62 else 2
                        for k in range(fine):
                            place = k / fine
                            level = (0.95 if place == 0.5 else 0.5 if place == 0 else 0.36) * rng.uniform(0.85, 1.1)
                            hit("hats", now + place, level * air, 2.5, pan=0.22 if k % 2 else 0.1, force=0.4 + 0.4 * (place == 0.5))
                        if ending and at == meter - 1:
                            hit("openhat", now + 0.5, 0.8 * air, 2, pan=-0.2)
                if on("shaker", now):
                    for k in range(4):
                        # A shaker starts to move before the beat that it plays.
                        level = (0.9 if k == 2 else 0.7 if k == 0 else 0.45) * rng.uniform(0.85, 1.1) * air
                        self.put(section, "shaker", now + k / 4, 0.5, 0, level, self.late(rng, 4) - (0.06 if k % 2 else 0.04), pan=-0.35, force=float(k % 2))
                if on("taiko", now):
                    if at == 0:
                        hit("taiko", now, 1.0, 2, force=0.5 + 0.4 * power)
                    if mood == "triumph" and meter == 4:
                        if at == 1:
                            hit("taiko", now + 0.5, 0.5, 3, pan=-0.25, force=0.4)
                        if at == 2:
                            hit("taiko", now, 0.68, 3, pan=0.2, force=0.5)
                        if at == 3 and count % 2:
                            hit("taiko", now + 0.5, 0.45, 3, pan=-0.2, force=0.4)
                            hit("taiko", now + 0.75, 0.55, 3, pan=0.25, force=0.4)
                    elif at == meter - 1 and count % 2:
                        hit("taiko", now + 0.5, 0.42, 3, pan=0.2, force=0.3)
                if on("toms", now) and not (ending and at == meter - 1):
                    shape = (1, 0, 0, 0.55, 0, 0, 0.75, 0, 0, 0.5, 0, 0, 0.8, 0, 0.4, 0) if meter == 4 else (1, 0, 0, 0.5, 0, 0.6, 0.7, 0, 0.45, 0.6, 0, 0)
                    for k in range(4):
                        level = shape[at * 4 + k]
                        if level:
                            hit("toms", now + k / 4, level * 0.8 * air, 3, pan=0.5 * (-1) ** (at + k), note=self.tom(at * 4 + k), force=0.3 + 0.4 * power)
                if middle and on("clap", now) and mood == "triumph" and power > 0.85:
                    hit("taiko", now, 0.6, 2, force=0.6)
            if ending and (on("toms", beat) or on("taiko", beat)) and beats == meter and (not closing or section.swell):
                self.fill(section, beat + meter - (2 if closing and section.swell else 1), beat + meter, 0.62 + 0.3 * power)

    def tom(self, k):
        return near(self.key[0] + (0, 7, 12, 5)[k % 4], 46)

    def fill(self, section, start, end, level):
        """Drums that go down, into the next bar."""
        steps = int((end - start) * 4)
        part = "toms" if "toms" in section.parts or section.mood in ("drive", "triumph") else "taiko"
        for k in range(1 if steps <= 4 else 0, steps):
            note = near(self.key[0] + (12, 12, 7, 7, 5, 0, 0, 0)[k * 8 // steps], 48)
            self.put(section, part, start + k / 4, 0.5, note, level * (0.5 + 0.5 * k / steps), 0, pan=0.55 - 1.1 * k / steps, force=0.35 + 0.5 * k / steps)

    # ── The tune, and the answers in the pauses ──

    def tune_notes(self, section, start, end, center, bar_zero):
        """The tune over the chords, between two beats: (beat, beats, note). A phrase starts at its own place. After that,
        each bar starts on the note of its chord that is nearest to the note before it, so the tune can be sung."""
        out, last = [], None
        scale = {(self.key[0] + step) % 12 for step in self.key[1]}
        for bar in range((end - bar_zero + self.meter - 1) // self.meter):
            first = None
            for at, beats, step, beside in self.tune[bar % len(self.tune)]:
                beat = bar_zero + bar * self.meter + at
                if not start <= beat < end - 0.45:
                    continue
                chord = self.chord_at(section, beat)
                rungs = sorted({near(note, center) + 12 * octave for note in chord.notes[:3] for octave in (-1, 0, 1, 2)})
                if first is None or first[2] is not chord:
                    if last is None or (first is None and bar % len(self.tune) == 0):
                        root = min(range(len(rungs)), key=lambda k: (rungs[k] % 12 != chord.root, abs(rungs[k] - (center - 4))))
                        at_rung = root + step
                    else:
                        at_rung = min(range(len(rungs)), key=lambda k: (abs(rungs[k] - last) + 12 * (not center - 8 <= rungs[k] <= center + 13), rungs[k]))
                    first = (at_rung, step, chord)
                note = rungs[max(0, min(len(rungs) - 1, first[0] + step - first[1]))]
                while beside:
                    note += 1 if beside > 0 else -1
                    if note % 12 in scale:
                        beside -= 1 if beside > 0 else -1
                out.append((beat, min(beats, end - beat - 0.15), note))
                last = note
        return out

    def answers(self, section):
        """What plays where the voice does not, and under it only a low line of the tune where the music is large."""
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
            large = self.plays(section, "lead", first) and last - whole >= self.meter
            if large:
                for beat, beats, note in self.tune_notes(section, whole, last, 74, whole):
                    self.put(section, "lead", beat, beats, note, 1.0, self.late(rng, 6), light=(0.45 + 0.3 * power, 0.55 + 0.3 * power), rise=0.05, fall=0.4)
                continue
            if mood.answer == "drone" or a <= 0.01 and section.mood in ("tense",):
                continue
            chord = self.chord_at(section, first)
            part = mood.answer if mood.answer in section.parts else "bells" if "bells" in section.parts else "keys" if "keys" in section.parts else "pluck"
            if part not in section.parts:
                continue
            if part == "keys" or last - first >= self.meter and section.mood in ("calm", "intimate", "wonder"):
                # The head of the tune, played alone.
                zero = whole if last - whole >= self.meter else first
                part = "keys" if "keys" in section.parts else part
                for beat, beats, note in self.tune_notes(section, zero, min(last, zero + 2 * self.meter), 76 if part == "keys" else 79, zero):
                    self.put(section, part, beat, max(beats, 1.5) + 0.8, note, 0.82 * rng.uniform(0.92, 1.05), self.late(rng, 8), force=0.5, pan=0.1)
            else:
                notes = self.ladder(chord, 76 if part == "pluck" else 79, 4)
                fine = 4 if part == "pluck" else 2
                for k in range(min(4, int((last - first) * fine))):
                    self.put(section, part, first + (k + 1) / fine, 2, notes[min(k, len(notes) - 1)], 0.7 + 0.08 * k, self.late(rng, 4), pan=-0.3 + 0.2 * k, force=0.75)
        if "lead" in section.parts and section.energy[1] >= 0.75:
            for a, b in self.speech.phrases:
                first = section.start + -(-(int(a / self.beat) + 1 - section.start) // self.meter) * self.meter
                first = max(first, section.start)
                last = min(stop, int(b / self.beat))
                for beat, beats, note in self.tune_notes(section, first, last, 60, section.start):
                    if beats >= 1 and self.plays(section, "strings", beat):
                        self.put(section, "strings", beat, beats, note, 0.8, light=(0.35, 0.5), rise=0.12, fall=0.4)

    # ── Moments, and what leads into a section ──

    def effect(self, section, name, at, level=1.0, seconds=0.0, notes=(), force=0.7):
        self.notes[section.index].append(Note(name, at, seconds, 0, level, force=force, notes=notes))

    def accents(self, section, moments):
        """The sound of a moment: what its mood does, or what the plan names."""
        for place in moments:
            # The accent of a moment without a grid belongs to the end of a word or to a picture, so the author names it.
            kind = place.given.get("accent", MOODS[section.mood].accent if place.exact else "none")
            at = self.seconds(place.beat) if place.exact else place.spoken
            beat = at / self.beat
            power = section.power(beat)
            chord = self.chord_at(section, beat)
            high = self.ladder(chord, 79, 4)
            if kind == "bell":
                for note, level, late in ((high[1], 0.9, 0), (high[0] - 12, 0.5, 0.004)):
                    self.notes[section.index].append(Note("bells", at + late, 2.5, note, level, force=0.6))
            elif kind == "hit":
                for note in harmony.voicing(chord, None, 55, 76, 4):
                    self.notes[section.index].append(Note("spiccato", at, 0.4, note, 0.6, force=1.0))
                if power > 0.2:
                    self.notes[section.index].append(Note("kick", at, 0.4, 0, 0.9, force=0.8))
            elif kind == "taiko":
                self.notes[section.index].append(Note("taiko", at, 1, 0, 1.0, force=0.6))
                for note in (near(chord.bass, 36), near(chord.bass, 48)):
                    self.notes[section.index].append(Note("spiccato", at, 0.5, note, 0.6, force=1.0))
            elif kind == "impact":
                self.effect(section, "impact", at, 0.45 + 0.35 * power, force=0.6)
                self.effect(section, "crash", at, 0.5 * power)
            elif kind == "drop":
                self.effect(section, "drop", at, 0.8)
            elif kind == "snap":
                self.notes[section.index].append(Note("snap", at, 0.3, 0, 1.0))

    def lead_in(self, section, before):
        """What leads into a section, and what marks its start. A riser is softer under the voice."""
        at = self.seconds(section.start)
        power = section.power(section.start)
        room = at - self.seconds(before.start) if before else at
        chord = section.slots[0][2]
        notes = tuple(harmony.voicing(chord, None, 57, 74, 4))
        for name in section.lead_in:
            if name == "riser":
                seconds = min(room * 0.8, self.seconds(2 * self.meter) if self.seconds(self.meter) < 2.6 else self.seconds(self.meter), 5.0)
                # A riser is whole beats long, so that it starts where the ear expects a start.
                seconds = max(1, int(seconds / self.beat + 0.01)) * self.beat
                self.effect(section, "riser", at - seconds, (0.5 + 0.5 * power) * (1 - 0.45 * self.speech.busy(at - seconds, seconds)), seconds, tuple(notes[:3]))
            elif name == "reverse":
                seconds = min(room * 0.8, max(1.2, self.seconds(2)), 2.6)
                self.effect(section, "reverse", at - seconds, 0.75, seconds, notes)
            elif name == "fill" and before:
                self.fill(before, section.start - min(2, section.start - before.start), section.start, 0.7)
            elif name == "impact":
                # A small step up is a soft blow. The author who names a blow gets all of it.
                size = 1.0 if before is None or "into" in section.given else min(1.0, max(0.35, 3.2 * (power - before.energy[1])))
                self.effect(section, "impact", at, size * (0.35 + 0.65 * power), force=power * size)
                if power > 0.45:
                    self.effect(section, "crash", at, size * (0.4 + 0.6 * power))
                if power > 0.6 and size > 0.6:
                    self.effect(section, "down", at + 0.02, 0.6, 3.0)
            elif name == "drop":
                self.effect(section, "drop", at, 0.5 + 0.5 * power)
            elif name == "bell":
                high = self.ladder(chord, 79, 3)
                self.notes[section.index] += [Note("bells", at, 3, high[0], 0.85, force=0.5), Note("bells", at + 0.01, 3, high[0] - 12, 0.5, force=0.4)]
            elif name == "taiko":
                self.notes[section.index].append(Note("taiko", at, 1, 0, 1.0, force=0.6))

    def ending(self, section):
        """The last chord: the home of the key, and time to hear it go."""
        beat, at = section.end, self.seconds(section.end)
        seconds = min(6.0, max(0.8, self.total - at - 0.35))
        power = section.energy[1]
        chord = section.home
        put = lambda part, note=0, level=1.0, late=0.0, **how: self.notes[section.index].append(Note(part, at + late, seconds, note, level, **how))
        has = lambda part: part in section.parts
        glow = (self.light(section, beat - 1, 0.1), 0.1)
        strong = power >= 0.55
        for part, low, high, count in (("pad", 57, 77, 4), ("strings", 62, 84, 3), ("choir", 60, 79, 3), ("horns", 50, 66, 3)):
            if has(part) and (section.parts[part] <= power):
                for note in harmony.voicing(chord, self.before.get(part) if len(self.before.get(part) or ()) == count else None, low, high, count):
                    put(part, note, 0.95, light=glow, rise=0.04 if strong else 0.3, fall=0.4)
        if has("strings") and section.parts["strings"] <= power:
            put("strings", near(chord.root, 50), 1.0, light=glow, rise=0.1, fall=0.4)
        if has("drone"):
            for note in (near(chord.root, 37), near(chord.root, 37) + 12, near(chord.root, 37) + 7):
                put("drone", note, 0.8, light=glow, rise=0.1, fall=0.5)
        if has("sub") or has("bass"):
            put("sub", near(chord.root, 33), 1.0, rise=0.03, fall=0.5)
        if has("keys"):
            for k, note in enumerate((near(chord.root, 38), near(chord.root, 50), *harmony.voicing(chord, None, 57, 74, 3))):
                put("keys", note, 0.8, 0.03 * k, force=0.4)
        if has("pluck") and not any(map(has, ("pad", "strings", "keys", "choir", "horns"))):
            for k, note in enumerate(self.ladder(chord, 62, 5)):
                put("pluck", note, 0.9, 0.03 * k, pan=-0.3 + 0.15 * k, force=0.5)
        if has("bells"):
            for k, note in enumerate(self.ladder(chord, 74, 4)):
                put("bells", note, 0.6 + 0.08 * k, 0.25 * self.beat * k, pan=-0.3 + 0.2 * k, force=0.5)
        if strong:
            for part in filter(has, ("kick", "taiko")):
                put(part, force=0.8)
            if has("taiko") or has("kick"):
                self.effect(section, "impact", at, 0.3 + 0.5 * power, force=0.6)
                self.effect(section, "crash", at, 0.3 + 0.5 * power)

    def compose(self):
        for k, section in enumerate(self.sections):
            before = self.sections[k - 1] if k else None
            for part in (self.pad, self.choir, self.strings, self.horns, self.sub, self.bass, self.pluck, self.spiccato, self.keys, self.bells):
                part(section)
            if "drone" in section.parts:
                self.drone(section)
            self.drums(section)
            self.answers(section)
            inside = [m for m in self.moments if section.start <= m.beat < (self.sections[k + 1].start if k + 1 < len(self.sections) else 10 ** 9) and not (m.exact and m.beat == section.start and section.lead_in and "accent" not in m.given)]
            self.accents(section, inside)
            self.lead_in(section, before)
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
    move = -0.2 + 0.36 * k / (count - 1) if k < count - 1 else 0.24
    return (move - 0.14 * (k == count - 2 and count > 3)) * (0.6 if mood in ("calm", "intimate") else 1.0) * min(1.0, (count - 1) / 3)


def arrange(plan, score, line, seed):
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
        mark = "taiko" if section.mood == "tense" else "bell"
        # Two sections that are as strong as each other do not always meet in the same way.
        even = random.Random(f"{seed}/{k}/into").choice((("reverse", mark), (mark,), ("reverse", mark), ("fill", mark) if "kick" in before.parts and before.energy[1] >= 0.45 else ("reverse",)))
        automatic = ("riser", "fill", "impact", "drop") if rise >= 0.3 and not gap else ("reverse", "impact") if rise >= 0.14 else even if rise > -0.12 else ("drop",) if section.mood == "tense" and before.energy[1] > 0.5 else (mark,)
        section.lead_in = given_into(section.given, automatic if section.parts else ())
        before.swell = rise >= 0.14
        if "impact" in section.lead_in:
            section.blow = min(1.0, section.energy[0] + 0.1)
            length = section.start - before.start
            if rise >= 0.3 and not gap and length >= 2 * meter:
                before.cut = 1.0 if rise >= 0.5 and beat < 0.75 else 0.5
    return sections


def given_into(given, automatic=()):
    if "into" not in given:
        return tuple(automatic)
    return tuple(given["into"]) if isinstance(given["into"], list) else () if given["into"] == "none" else (given["into"],)


def compose(plan, score, line, seed):
    """The sections of a score and the notes of each one."""
    speech = Speech(line.beats, line.total)
    sections = arrange(plan, score, line, seed)
    notes = Composer(plan, sections, score.moments, speech, line.total, seed).compose()
    return sections, notes, speech
