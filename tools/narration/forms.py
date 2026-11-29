"""The shape of a section: how it starts, grows, peaks and lets go, where it rests, and where everything stops or hits.

Music that goes on is a carpet. What a listener feels is the change: a start with little, a build, one peak, and the air
after it. So each section has a shape, also in a plan of three lines. A rest is a comma in the music: no player starts a
note, and what was played rings out. A stop is a full stop: the hall goes too, a low tone is all that stays, and it ends before the blow.

This module has no dependency, so the checks of a film can use it."""
from dataclasses import dataclass, field

LEAST = 6.0          # Seconds. A section that is shorter is one gesture, and has no shape of its own.
PHRASE = 7.5         # About how long a phrase is, in seconds.
DEEP, SHALLOW = 34.0, 20.0   # Decibels that a stop takes: one that the plan names, and one before a blow.


@dataclass
class Form:
    levels: list = field(default_factory=list)   # (beat, decibels)
    drives: list = field(default_factory=list)   # (beat, what is added to the energy)
    rests: list = field(default_factory=list)    # (from beat, to beat, True for a hard one) in which nothing new is played
    stops: list = field(default_factory=list)    # (from, to, decibels) in seconds: the echoes stop too
    hits: list = field(default_factory=list)     # (seconds, how strong, True for one that the plan names)

    def level(self, beat):
        return line(self.levels, beat)

    def drive(self, beat):
        return line(self.drives, beat)

    def rest(self, beat):
        return any(a - 1e-6 <= beat < b - 1e-6 for a, b, _ in self.rests)

    def pieces(self, beat, beats, hard=False):
        """The parts of a time that are no rest: (from, to, True when a rest came before it). With `hard`, only the rests
        that the plan names count: a drone holds through a comma."""
        out, at, end, after = [], beat, beat + beats, False
        for a, b, own in sorted(self.rests):
            if hard and not own:
                continue
            if b <= at + 1e-6 or a >= end - 1e-6:
                continue
            if a > at + 0.1:
                out.append((at, a, after))
            at, after = max(at, b), True
        if end > at + 0.1:
            out.append((at, end, after))
        return out


def line(points, at):
    """A line through points, with the first and the last one held."""
    if not points:
        return 0.0
    if at <= points[0][0]:
        return points[0][1]
    for (a, low), (b, high) in zip(points, points[1:]):
        if at < b:
            u = (at - a) / max(b - a, 1e-9)
            return low + (high - low) * u * u * (3 - 2 * u)
    return points[-1][1]


def peak_of(section, speech, beat):
    """Where a section has its peak, as a part of it: in its longest pause of the voice, where the music is free. With no
    pause it is at three quarters."""
    start, seconds = section.start * beat, (section.end - section.start) * beat
    best = None
    for a, b in speech.windows:
        low, high = max(a, start), min(b, start + seconds)
        u = (low + 0.4 - start) / seconds
        if high - low >= 1.8 and 0.4 <= u <= 0.92 and (best is None or high - low > best[0]):
            best = (high - low, u)
    return best[1] if best else 0.74


def shape(section, following, speech, meter, beat, rng, sings=True):
    """The form of one section. `following` is the section after it, or None."""
    form, length = Form(), section.end - section.start
    seconds, power = length * beat, sum(section.energy) / 2
    at = lambda u: section.start + u * length
    if section.given.get("arc") is False or seconds < LEAST:
        return form
    last = following is None
    quiet, loud = power < 0.5, power >= 0.78
    low, high, end = (-7.5, 2.0, -6.0) if quiet else (-1.5, 1.0, -2.0) if loud else (-5.5, 2.0, -4.0)
    top = peak_of(section, speech, beat)
    grows = section.energy[1] - section.energy[0]
    if section.swell or grows > 0.05:
        end = high
    if last:
        end = high * 0.5
    if abs(grows) > 0.05:
        # The plan says how it moves. The shape makes the start thinner and the end fuller, or the other way round.
        form.levels = [(at(0), -0.55 * abs(low)), (at(0.5), -0.2 * abs(low)), (at(0.92), high), (at(1), high)] if grows > 0 else [(at(0), high), (at(0.3), 0.0), (at(1), 0.7 * low)]
        form.drives = [(at(0), -0.12), (at(0.35), -0.04), (at(0.8), 0.03)] if grows > 0 else [(at(0), 0.04), (at(1), -0.10)]
    elif section.blow > 0.3:
        # It comes in with a blow, so it starts full, steps back, and climbs to its own peak.
        form.levels = [(at(0), high), (at(0.10), 0.5 * high), (at(0.34), 0.62 * low), (at(max(0.4, top - 0.16)), -0.2 * abs(low)), (at(top), high), (at(min(0.96, top + 0.16)), -0.25 * abs(low)), (at(1), end)]
        form.drives = [(at(0), 0.06), (at(0.12), 0.0), (at(0.34), -0.14), (at(max(0.4, top - 0.1)), 0.0), (at(top), 0.10), (at(1), 0.06 if section.swell else -0.12)]
    else:
        form.levels = [(at(0), low), (at(0.22), 0.72 * low), (at(max(0.28, top - 0.18)), -0.2 * abs(low)), (at(top), high), (at(min(0.96, top + 0.16)), -0.25 * abs(low)), (at(1), end)]
        form.drives = [(at(0), -0.20 if quiet else -0.16), (at(0.24), -0.12), (at(max(0.3, top - 0.1)), 0.0), (at(top), 0.12), (at(1), 0.08 if section.swell else -0.16)]
    form.rests = commas(section, form, speech, meter, beat, rng, at(top), quiet, loud, last)
    strong = section.like in ("tense", "drive", "triumph", "heist") and power > 0.28
    form.hits = [(b * beat, 1.0, False) for a, b, _ in form.rests if strong and b < section.end - 0.5]
    return form


def commas(section, form, speech, meter, beat, rng, top, quiet, loud, last):
    """The rests between the phrases. A quiet section has one after each phrase, a strong one after some, and a triumph has
    almost none. No rest is where the voice is silent: the music speaks there."""
    length = section.end - section.start
    bars = next((n for n in (4, 2, 1) if n * meter * beat <= PHRASE * 1.35), 1)
    phrase = bars * meter
    wait = min(meter, max(1, round((1.45 if quiet else 1.2) / beat)))
    out = []
    for k in range(1, (length - 1) // phrase + 1):
        to = section.start + k * phrase
        if to > section.end - meter or not (quiet or k % (3 if loud else 2) == 0):
            continue
        a, b = (to - (wait if not loud else max(0.5, round(0.55 / beat * 2) / 2))), to
        silent = any(min(b * beat, high) - max(a * beat, low) > 0.5 and high - low > 1.8 for low, high in speech.windows)
        if abs(to - top) < 0.75 * meter or silent:
            continue
        # The start of a section with one voice or two has silence of its own.
        out.append((float(a), float(b), False))
    if not section.swell and not last and not loud and length * beat > 12.5:
        # The air at the end, before the next picture.
        rest = min(meter, max(1, round((1.9 if quiet else 1.1) / beat)))
        out.append((section.end - float(rest), float(section.end), False))
    return out
