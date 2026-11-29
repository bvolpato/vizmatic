"""The shape of a section: how it starts, grows, peaks and lets go, where it breathes, and where the author wants a rest, a
stop or a hit.

Music that goes on is a carpet. What a listener feels is the change, so each section has a shape, also in a plan of three
lines: a start with little, a build, one peak, and the air after it. It breathes where the voice does: at the end of a
sentence it steps back by some decibels, and it comes back so slowly that nobody hears a hand on a fader. It never does so
on a grid of bars, because a speaker has no bars. Silence, and a hard return from it, are for the author: a rest, a stop and
a hit that the plan names.

This module has no dependency, so the checks of a film can use it."""
from dataclasses import dataclass, field

LEAST = 6.0          # Seconds. A section that is shorter is one gesture, and has no shape of its own.
BACK = 0.8           # Seconds that a breath takes to come back, at least.
REST = 12.0          # Decibels under which the music comes back after a rest that the plan names.
EASY = 1.1           # Seconds in which it does.
HUSH = 10.0          # Decibels that all the music steps back before a blow, so that the blow lands in room.


@dataclass
class Form:
    levels: list = field(default_factory=list)   # (beat, decibels)
    drives: list = field(default_factory=list)   # (beat, what is added to the energy)
    breaths: list = field(default_factory=list)  # (from, down, up, back, decibels) in seconds: a step back, and the way out of it
    rests: list = field(default_factory=list)    # (from beat, to beat, True when it comes back hard) with nothing played: the plan names them
    hushes: list = field(default_factory=list)   # (from, down, until, decibels) in seconds: all the music steps back before a blow
    stops: list = field(default_factory=list)    # (from, to) in seconds: silence, and the echoes are cut too
    hits: list = field(default_factory=list)     # Seconds at which all the players hit

    def level(self, beat, seconds):
        """Decibels at a time: the shape, and the breath that it is in."""
        down = max((depth * ease((seconds - a) / max(b - a, 1e-3)) * ease((d - seconds) / max(d - c, 1e-3)) for a, b, c, d, depth in self.breaths if a < seconds < d), default=0.0)
        return line(self.levels, beat) - down

    def drive(self, beat):
        return line(self.drives, beat)

    def thin(self, seconds):
        """Is this in a breath? The small sounds of the rhythm wait there, and the rest plays on."""
        return any(b - 0.1 <= seconds < c for _, b, c, _, _ in self.breaths)

    def rest(self, beat):
        return any(a - 1e-6 <= beat < b - 1e-6 for a, b, _ in self.rests)

    def pieces(self, beat, beats):
        """The parts of a time that are no rest: (from, to, how it comes back: None when no rest came before it, and True
        when it comes back hard)."""
        out, at, end, after = [], beat, beat + beats, None
        for a, b, hard in sorted(self.rests):
            if b <= at + 1e-6 or a >= end - 1e-6:
                continue
            if a > at + 0.1:
                out.append((at, a, after))
            at, after = max(at, b), hard
        if end > at + 0.1:
            out.append((at, end, after))
        return out


def ease(u):
    u = min(1.0, max(0.0, u))
    return u * u * (3 - 2 * u)


def line(points, at):
    """A line through points, with the first and the last one held."""
    if not points:
        return 0.0
    if at <= points[0][0]:
        return points[0][1]
    for (a, low), (b, high) in zip(points, points[1:]):
        if at < b:
            return low + (high - low) * ease((at - a) / max(b - a, 1e-9))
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


def shape(section, following, speech, beat, rng):
    """The form of one section. `following` is the section after it, or None."""
    form, length = Form(), section.end - section.start
    seconds, power = length * beat, sum(section.energy) / 2
    at = lambda u: section.start + u * length
    if section.given.get("arc") is False or seconds < LEAST:
        return form
    quiet, loud = power < 0.5, power >= 0.78
    low, high, end = (-3.5, 2.0, -3.0) if quiet else (-1.5, 1.0, -2.0) if loud else (-3.5, 2.0, -3.0)
    top = peak_of(section, speech, beat)
    grows = section.energy[1] - section.energy[0]
    if section.swell or grows > 0.05:
        end = high
    if following is None:
        end = high * 0.5
    climb, fall = max(0.4, top - 0.16), min(0.96, top + 0.16)
    if abs(grows) > 0.05:
        # The plan says how it moves. The shape makes the start thinner and the end fuller, or the other way round.
        form.levels = [(at(0), -0.55 * abs(low)), (at(0.5), -0.2 * abs(low)), (at(0.92), high), (at(1), high)] if grows > 0 else [(at(0), high), (at(0.3), 0.0), (at(1), 0.7 * low)]
        form.drives = [(at(0), -0.10), (at(0.35), -0.04), (at(0.8), 0.03)] if grows > 0 else [(at(0), 0.04), (at(1), -0.10)]
    elif section.blow > 0.3:
        # It comes in with a blow, so it starts full, steps back, and climbs to its own peak.
        form.levels = [(at(0), high), (at(0.10), 0.5 * high), (at(0.34), 0.62 * low), (at(climb), -0.2 * abs(low)), (at(top), high), (at(fall), -0.25 * abs(low)), (at(1), end)]
        form.drives = [(at(0), 0.06), (at(0.12), 0.0), (at(0.34), -0.12), (at(max(0.4, top - 0.1)), 0.0), (at(top), 0.10), (at(1), 0.06 if section.swell else -0.10)]
    else:
        form.levels = [(at(0), low), (at(0.22), 0.72 * low), (at(max(0.28, top - 0.18)), -0.2 * abs(low)), (at(top), high), (at(fall), -0.25 * abs(low)), (at(1), end)]
        form.drives = [(at(0), -0.14), (at(0.24), -0.10), (at(max(0.3, top - 0.1)), 0.0), (at(top), 0.12), (at(1), 0.08 if section.swell else -0.12)]
    if not loud:
        form.breaths = breaths(section, speech, beat, rng, at(top) * beat, quiet)
    return form


def hush(blow, last, speech):
    """Where the music steps back before a blow: from the end of the last sentence that is about two seconds before it, and
    from there at the latest. `last` is the blow before. None where two blows are too near for that."""
    ends = [stop + 0.1 for stop, _ in speech.sentences if blow - 3.6 <= stop <= blow - 2.1]
    start = max(ends, default=blow - 2.3)
    start = max(start, last + 0.9)
    return (start, start + 0.6, blow, HUSH) if blow - start >= 1.1 else None


def breaths(section, speech, beat, rng, top, quiet):
    """Where a section breathes: at the ends of some sentences, some seconds apart, and no two of them alike. Not where the
    voice is silent for long, because the music speaks there, and not at the peak."""
    start, end = section.start * beat, section.end * beat
    out, after = [], start + rng.uniform(4.5, 9.0)
    for stop, go in speech.sentences:
        if stop < after or go > end - 2.5 or go - stop > 2.2 or abs(stop - top) < 2.0:
            continue
        long, back = rng.uniform(0.4, 1.6), rng.uniform(BACK, 1.7)
        down = stop + rng.uniform(0.05, 0.3)
        out.append((down - rng.uniform(0.5, 0.9), down, down + long, down + long + back, rng.uniform(3.0, 4.8) if quiet else rng.uniform(2.2, 3.6)))
        after = out[-1][3] + (rng.uniform(4.0, 11.0) if quiet else rng.uniform(7.0, 16.0))
    return out
