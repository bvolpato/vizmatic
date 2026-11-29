"""The sound effects of a film: things that hit, slide, roll, pour and hum. Each one is made here, from what it does.

A thing that is hit rings with the modes of its body, and its material sets how fast each mode dies. Air, paper and water
are noise whose spectrum moves with the speed of the thing, and many small events. A sound gets its length, its size, its
speed, its pitch and its material, and the same request gives the same samples each time.

`render` is the one function that the mix calls. SOUND_EFFECTS of checks.py says what there is."""
import zlib
from dataclasses import dataclass

import numpy as np
from scipy.signal import oaconvolve, resample_poly

import checks
from acoustics import (BAR, BELL, COIN, CUP, RATE, TAU, bubble, clock, dies, ease, edges, loudness, octaves, paint, panel, peak, poisson, power_law, put, ring,
                       scatter, slow, struck, swell, thump, through, tick, wander)

LEAST = {"hit": 0.0, "gesture": 0.12, "run": 0.6, "loop": 0.6}   # Seconds that a sound is made for at least, before it is cut.
CEILING = 10 ** (14 / 20)   # The peak of a sound over its loudness, at most.
LONGEST = 16.0   # Seconds of a sound that stays, made in one go. A longer one is laid from pieces of it.


@dataclass
class Ask:
    """What a sound is asked for. `k` moves its frequencies: a large thing is low, and a pitch is in half steps."""
    seconds: float
    size: float
    speed: float
    pitch: float
    material: str | None
    rng: np.random.RandomState
    top: float | None = None   # Where a move is at its fastest, from 0 to 1.

    @property
    def k(self):
        return 2 ** (self.pitch / 12) / self.size

    def track(self, seconds, sides=1):
        n = int(round(seconds * RATE))
        return np.zeros((n, 2) if sides == 2 else n)

    def near(self, value, by=0.06):
        """A value with a little of chance, so that two hits in a row differ."""
        return value * float(np.exp(np.clip(self.rng.normal(0, by), -2 * by, 2 * by)))


# ── Air ──────────────────────────────────────────────────────────────────────────────────────────

def whoosh(a):
    s, lean, top = a.seconds, a.k * a.speed ** 0.35, (a.top or 0.57) * a.seconds
    rise, fall = 0.47 * top, 0.47 * (s - top)

    def shape(t, f):
        v = swell(t, top, rise, fall, 1.8)
        c = (210 + 1500 * v ** 1.5) * lean
        return octaves(f, c, 0.85) * v ** 1.4 + 0.6 * octaves(f, 115 * a.k, 0.8) * v ** 1.3 + 0.55 * octaves(f, 2.3 * c, 0.24) * v ** 2.4 + 0.24 * octaves(f, 6500 * lean ** 0.4, 0.9) * v ** 3
    x = paint(a.rng, s, shape, 2, same=0.6)
    return edges(x * slow(a.rng, s, 14, 0.78, 1.1)[:, None], 0.02 * s, 0.06 * s), top


def pass_(a):
    """A thing that goes by from the left to the right: its level is one over its distance, and its pitch follows its speed."""
    s, near, v = a.seconds, 2.6 * a.size, 46.0 * a.speed
    away = lambda t: np.sqrt(near ** 2 + (v * (t - s / 2)) ** 2)
    ratio = lambda t: 1 / (1 + v * v * (t - s / 2) / away(t) / 343.0)

    def shape(t, f):
        level, c = (near / away(t)) ** 0.8, 460 * a.k * ratio(t)
        return level * (octaves(f, c, 0.8) + 0.4 * octaves(f, c * 0.26, 0.6) + 0.36 * level * octaves(f, 3600 * ratio(t) ** 2, 0.8))
    x = paint(a.rng, s, shape)
    t = clock(s)[:len(x)]
    level = (near / away(t)) ** 0.8
    # It turns or it shakes as it flies, so it has a tone, and an ear hears the fall of that tone as it goes by.
    phase = TAU * np.cumsum(196 * a.k * ratio(t)) / RATE
    tone = sum(g * np.sin(h * phase + 0.15 * h * slow(a.rng, s, 7, -1, 1)) for h, g in ((1, 1.0), (2, 0.8), (3, 0.55), (4, 0.4), (5, 0.28), (7, 0.16), (9, 0.09)))
    x = 0.75 * x / np.abs(x).max() + 0.17 * tone * level ** 0.9 * slow(a.rng, s, 16, 0.7, 1.0)
    x *= ease(t / (0.16 * s)) * ease((s - t) / (0.18 * s))
    place = (v * (t - s / 2) / away(t) * 0.92 + 1) * np.pi / 4
    x = edges(x, 0.02 * s, 0.05 * s)
    return np.stack([x * np.cos(place), x * np.sin(place)], axis=1), s / 2


def cloth(a):
    s = a.seconds
    out = a.track(s, 2)
    for k, (at, long, level) in enumerate(((0.0, 0.46, 0.8), (0.30, 0.42, 1.0), (0.62, 0.36, 0.6))):
        piece = long * s

        def shape(t, f):
            v = swell(t, 0.42 * piece, 0.22 * piece, 0.30 * piece)
            return v * (octaves(f, (900 + 1700 * v) * a.k ** 0.5, 0.95) + 0.5 * octaves(f, 260 * a.k, 0.8) + 0.30 * octaves(f, 5200, 0.8) * v)
        x = paint(a.rng, piece, shape, 2, same=0.7, size=512)
        # Threads that let go: the rub of a cloth is not even.
        x *= (0.55 + 0.45 * np.abs(through(a.rng.normal(size=len(x)), 25, 130)) * 2.2)[:, None]
        put(out, at * s, edges(x, 0.01, 0.03), level, -0.15 + 0.15 * k)
    return edges(out, 0.005, 0.05), 0.0


def wind(a):
    s, seed = a.seconds, a.rng.randint(1 << 30)
    own = lambda n: np.random.RandomState(seed + n)

    def shape(t, f):
        gust = wander(own(1), t, 0.45 * a.speed, 0.2, 1.0) * wander(own(2), t, 1.7 * a.speed, 0.75, 1.05)
        bend = 2 ** (1.1 * (gust - 0.6))
        howl = octaves(f, 330 * a.k * bend, 0.045) * gust ** 2 + 0.7 * octaves(f, 610 * a.k * bend ** 0.8, 0.035) * gust ** 2.6 + 0.3 * octaves(f, 1180 * a.k * bend ** 0.7, 0.04) * gust ** 3
        return gust ** 1.5 * (0.55 * octaves(f, 190 * a.k, 1.1) + 0.34 * octaves(f, 1000 * a.k * (0.5 + gust), 0.9)) + 2.6 * howl + 0.08 * octaves(f, 4800, 0.9) * gust ** 3
    return edges(paint(a.rng, s, shape, 2, size=4096, same=0.25), 0.05, 0.1), 0.0


# ── Blows ────────────────────────────────────────────────────────────────────────────────────────

def impact(a):
    rng, k, force, made = a.rng, a.k, a.speed, a.material
    out, big = a.track(3.0), a.size ** 0.5
    put(out, 0, thump(1.4, 52 * k, 2.6, 0.62 * big, 30), 0.85)
    put(out, 0.004, thump(2.4, 36 * k, 0.5, 1.2 * big, 12), 0.36)
    put(out, 0, {
        "felt": lambda: through(rng.normal(size=RATE // 3), 70, 520) * dies(clock(1 / 3), 0.14) * 0.55,
        "wood": lambda: struck(rng, 88 * k, panel(34, 0.43), "wood", force=force, contact=0.0012, longest=0.45) * 0.9,
        "stone": lambda: struck(rng, 150 * k, panel(40, 0.71), "stone", force=force, contact=0.0006, longest=0.40) * 0.9,
        "metal": lambda: struck(rng, 118 * k, panel(52, 0.37), "metal", force=force, contact=0.0009, longest=2.2) * 0.55,
        "glass": lambda: struck(rng, 410 * k, panel(44, 0.52), "glass", force=force, contact=0.0004, longest=0.8) * 0.5,
    }[made](), 1.0)
    if made != "felt":
        put(out, 0, tick(rng, 900, 9000, 0.03 / force), 0.28 * force ** 0.5)
        put(out, 0, through(rng.normal(size=RATE), 220, 2600) * dies(clock(1), 0.26), 0.16)
    put(out, 0.01, through(rng.normal(size=2 * RATE), 160, 1500) * dies(clock(2), 1.3) * ease(clock(2) / 0.05), 0.075)
    return edges(np.tanh(1.25 * out), 0.0004, 0.5), 0.0


def sub(a):
    t = clock(1.9 * a.size ** 0.4)
    long = 1.55 * a.size ** 0.4
    x = np.sin(TAU * np.cumsum(42 * a.k * (1 + 0.9 * np.exp(-t * 16 * a.speed))) / RATE)
    # A curve that is not the same up and down gives it the overtones that a small speaker can play.
    x = np.tanh(1.5 * x + 0.45 * x * x) * dies(t, long) + 0.5 * thump(len(t) / RATE, 84 * a.k, 1.0, 0.35 * long, 22)[:len(t)]
    return edges(x, 0.004, 0.35), 0.0


def boom(a):
    k, speed = a.k, a.speed

    def shape(t, f):
        return (0.9 * octaves(f, 50 * k, 0.75) * dies(t, 3.6 / speed) + 0.95 * octaves(f, 150 * k, 0.85) * dies(t, 2.8 / speed) + 0.75 * octaves(f, 420 * k, 0.9) * dies(t, 1.5 / speed)
                + 0.5 * octaves(f, 1100 * k, 1.0) * dies(t, 0.7 / speed) + 0.4 * octaves(f, 3600, 1.1) * dies(t, 0.16 / speed))
    s = 4.4 / speed ** 0.6
    x = paint(a.rng, s, shape, 2, size=512, same=0.7)
    # A large blow rolls: its echoes come back from many places.
    roll = slow(a.rng, s, 6, 0, 1) ** 1.5
    x *= (0.30 + 1.1 * roll * ease(clock(s) / 0.25) + 0.9 * dies(clock(s), 0.5))[:, None]
    low = a.track(s)
    put(low, 0, thump(s, 34 * k, 2.1, 2.2 / speed, 11), 0.9)
    put(low, 0, tick(a.rng, 300, 6000, 0.06), 0.5)
    return edges(np.tanh(1.2 * (0.7 * x + low[:, None])), 0.0012, 0.9), 0.0


def drop(a):
    t = clock(2.3 / a.speed)
    f = 33 * a.k + 150 * a.k * np.exp(-t * 2.1 * a.speed)
    phase = TAU * np.cumsum(f) / RATE
    x = np.tanh(1.5 * np.sin(phase) + 0.16 * np.sin(2 * phase)) * dies(t, 2.3 / a.speed)
    return edges(x, 0.006, 0.6 / a.speed), 0.0


def riser(a):
    """It ends on its moment, to the sample. The beats of its tremolo come faster and faster, so the ear knows when."""
    s, rng = a.seconds, a.rng
    t = clock(s)
    u = t / s

    def shape(t, f):
        v = t / s
        return (0.06 + v ** 1.4) * octaves(f, 170 * 2 ** (5.3 * v) * a.k ** 0.5, 0.75) + 0.22 * v ** 3 * octaves(f, 8500, 0.8) + 0.35 * v ** 2 * octaves(f, 90, 0.7)
    x = paint(rng, s, shape, 2, same=0.35)
    beat = 0.5 + 0.5 * np.cos(TAU * np.cumsum((1.6 + 17 * u ** 2.2) * a.speed) / RATE)
    x *= (u ** 1.5 * (1 - 0.5 * u * beat))[:, None]
    for note, level in ((0, 1.0), (7, 0.7), (12, 0.8), (19, 0.4)):
        for side, cents in ((0, -8), (1, 8)):
            f = 146.83 * a.k * 2 ** ((note + cents / 100) / 12) * 2 ** (u ** 1.8)
            phase = TAU * np.cumsum(f) / RATE
            wave = sum(np.sin(h * phase + h * cents) * h ** -1.35 / (1 + (f * h / (500 + 4200 * u)) ** 2) for h in range(1, 9))
            x[:, side] += 0.20 * level * wave * u ** 2.3 * (1 - 0.3 * u * beat)
    return edges(np.tanh(0.9 * x / np.abs(x).max()), 0.06 * s, 0.005), s


def reverse(a):
    """A cymbal and a chord that come backward, from nothing to their start."""
    s = a.seconds
    x = paint(a.rng, s, lambda t, f: dies(t, 0.85 * s) * (0.5 * octaves(f, 2600, 1.0) + octaves(f, 7200, 0.8)) + 0.35 * octaves(f, 420 * a.k, 0.9) * dies(t, 0.7 * s), 2, same=0.4)
    t = clock(s)
    for note in (0, 7, 12, 16, 24):
        f = 220.0 * a.k * 2 ** (note / 12)
        for side, cents in ((0, -5), (1, 5)):
            x[:, side] += 0.45 * sum(h ** -1.5 * dies(t, 1.1 * s / h ** 0.4) * np.sin(TAU * f * 2 ** (cents / 1200) * h * t + h * note) for h in range(1, 6) if f * h < 8000)
    return edges(x, 0.004, 0.12 * s)[::-1].copy(), s


# ── Things that are pressed ──────────────────────────────────────────────────────────────────────

def click(a):
    out = a.track(0.16 / min(1, a.speed) + 0.06)
    for at, level, high in ((0.0, 1.0, 1.0), (0.082 / a.speed, 0.28, 1.22)):
        put(out, at, struck(a.rng, 1750 * a.k * high, (1, 1.48, 2.2, 3.1, 4.4), "plastic", force=1.6, longest=0.035), 0.8 * level)
        put(out, at, struck(a.rng, 420 * a.k * high, panel(7), "plastic", longest=0.03), 0.5 * level)
        put(out, at, tick(a.rng, 2600, 13000, 0.004), 0.55 * level)
    return edges(out), 0.0


def switch(a):
    out, gap = a.track(0.3), 0.022 / a.speed
    put(out, 0, tick(a.rng, 2200, 8000, 0.006), 0.16)
    put(out, 0.004, struck(a.rng, 2400 * a.k, BAR, "metal", longest=0.05), 0.10)
    put(out, gap, struck(a.rng, 380 * a.k, panel(16, 0.5), "plastic", force=1.5, longest=0.09), 1.0)
    put(out, gap, thump(0.09, 165 * a.k, 0.7, 0.06), 0.75)
    put(out, gap, tick(a.rng, 1500, 10000, 0.007), 0.65)
    put(out, gap + 0.004, struck(a.rng, 3100 * a.k, BAR, "metal", longest=0.07), 0.12)
    return edges(out), gap


def button(a):
    out, back = a.track(0.42 / min(1, a.speed)), 0.15 / a.speed
    put(out, 0, thump(0.16, 118 * a.k, 1.0, 0.09), 1.0)
    put(out, 0.003, struck(a.rng, 430 * a.k, panel(14), "plastic", contact=0.0008, longest=0.08), 0.6)
    put(out, 0.006, tick(a.rng, 900, 5200, 0.010), 0.30)
    put(out, back, struck(a.rng, 640 * a.k, panel(12), "plastic", longest=0.06), 0.34)
    put(out, back, tick(a.rng, 1800, 7000, 0.006), 0.16)
    put(out, back + 0.002, thump(0.08, 190 * a.k, 0.4, 0.05), 0.20)
    return edges(out), 0.0


def _run(a, one, pace, tail, steady=0.0, accent=0.12, rings=0.0):
    """Events one after another, for the whole length: the keys of a person who types, or steps. `pace` is in seconds, and
    the last event can ring for `rings` seconds after the length."""
    out = a.track(a.seconds + rings, 2)
    at, k = 0.0, 0
    while k == 0 or at < a.seconds - tail:
        x = one(k)
        put(out, at, x, a.near(1.0, accent))
        at += max(0.25 * pace, pace * (1 + (1 - steady) * float(np.clip(a.rng.normal(0, 0.24), -0.5, 0.6)))) / a.speed
        k += 1
    return edges(out, 0.0004, max(0.5 * rings, min(0.03, 0.1 * a.seconds)))


def key(a):
    def one(k):
        x, high = a.track(0.2), a.near(a.k, 0.05)
        put(x, 0, tick(a.rng, 2600, 9000, 0.003), 0.22)
        put(x, 0.011, struck(a.rng, 520 * high, panel(13, 0.55), "plastic", force=1.3, longest=0.06), 0.9)
        put(x, 0.011, thump(0.07, 190 * high, 0.5, 0.045), 0.65)
        put(x, 0.011, struck(a.rng, 1650 * high, BAR, "metal", longest=0.05), 0.10)
        put(x, 0.011, tick(a.rng, 1800, 8000, 0.005), 0.30)
        put(x, 0.011 + a.near(0.078, 0.15), struck(a.rng, 780 * high, panel(10), "plastic", longest=0.05), 0.30)
        return edges(x)
    return _run(a, one, 0.135, 0.11), 0.0


def typewriter(a):
    def one(k):
        x, high = a.track(0.3), a.near(a.k, 0.035)
        n = int(0.018 * RATE)
        put(x, 0, through(a.rng.normal(size=n), 900, 4200) * np.linspace(0, 1, n) ** 2, 0.05)
        put(x, 0.018, struck(a.rng, 760 * high, BAR + (3.4, 7.1), "metal", force=1.2, longest=0.085), 0.62)
        put(x, 0.018, struck(a.rng, 240 * high, panel(16), "wood", longest=0.10), 0.5)
        put(x, 0.018, tick(a.rng, 1100, 11000, 0.014), 0.75)
        put(x, 0.018, thump(0.08, 150, 0.8, 0.05), 0.45)
        # The carriage lets go one tooth.
        put(x, 0.066, struck(a.rng, 2050 * high, BAR, "metal", longest=0.05), 0.16)
        put(x, 0.066, tick(a.rng, 2000, 7000, 0.005), 0.20)
        return edges(x)
    out = _run(a, one, 0.155, 0.13)
    return out, 0.018


def shutter(a):
    out, open_ = a.track(0.40 / min(1, a.speed) + 0.1), 0.030 + 0.07 / a.speed
    put(out, 0, thump(0.08, 175 * a.k, 0.8, 0.05), 0.75)
    put(out, 0, struck(a.rng, 640 * a.k, panel(18, 0.5), "plastic", force=1.2, longest=0.07), 0.6)
    for at, level in ((0.030, 1.0), (open_ + 0.030, 0.85)):
        put(out, at, tick(a.rng, 2200, 13000, 0.009), 0.75 * level)
        put(out, at, struck(a.rng, 2300 * a.k, BAR, "metal", longest=0.05), 0.22 * level)
        put(out, at + 0.006, tick(a.rng, 1500, 6000, 0.012), 0.30 * level)
    put(out, open_ + 0.062, thump(0.07, 195 * a.k, 0.6, 0.045), 0.5)
    put(out, open_ + 0.062, struck(a.rng, 760 * a.k, panel(14), "plastic", longest=0.05), 0.35)
    n = int(0.12 * RATE)
    motor = sum(np.sin(TAU * 225 * a.k * h * clock(0.12) + h) / h for h in range(1, 12)) * np.hanning(n)
    put(out, open_ + 0.085, through(motor * 0.5 + 1.2 * a.rng.normal(size=n) * np.hanning(n), 400, 5000), 0.022)
    return edges(out), 0.030


def projector(a):
    """Twenty-four times in one second, a claw pulls the film down by one picture, and the film slaps in its gate."""
    s, rate = a.seconds, 24.0 * a.speed
    out = paint(a.rng, s, lambda t, f: 0.5 * octaves(f, 700, 1.3) + 0.22 * octaves(f, 3500, 1.0), 2, same=0.5)
    out *= 0.085 / out.std()
    t = clock(s)
    hum = sum(level * np.sin(TAU * 100 * a.k ** 0.5 * h * t + 0.2 * np.sin(TAU * 0.6 * t) + h) for h, level in ((1, 0.6), (2, 1.0), (3, 0.4), (4, 0.5), (6, 0.3), (8, 0.2)))
    out += 0.055 * hum[:, None]
    claws, slaps = [], []
    for _ in range(7):
        x = np.zeros(int(0.06 * RATE))
        put(x, 0, struck(a.rng, a.near(820 * a.k), panel(14, 0.4), "metal", contact=0.0003, longest=0.035), 0.7)
        put(x, 0, struck(a.rng, a.near(260 * a.k), panel(10), "wood", longest=0.04), 0.6)
        put(x, 0, tick(a.rng, 1400, 9000, 0.007), 0.6)
        claws.append(edges(x))
        slaps.append(edges(through(a.rng.normal(size=1100), 1500, 7500)[200:] * np.hanning(900), 0.001, 0.004))
    count = int(s * rate)
    at = (np.arange(count) + 0.2) / rate + a.rng.normal(0, 0.0007, count)
    at = np.clip(at, 0, s - 0.07)
    turn = 0.8 + 0.2 * np.sin(TAU * np.arange(count) / 24 * 1.5)
    out += scatter(a.rng, s, at, turn * a.rng.uniform(0.8, 1.0, count), claws)[:, None] * 0.85
    out += scatter(a.rng, s, np.clip(at + 0.017 / a.speed, 0, s - 0.03), 0.16 * turn * a.rng.uniform(0.6, 1.0, count), slaps)[:, None] * np.array((1.0, 0.8))
    return edges(out, 0.02, 0.05), 0.0


def tape(a):
    s = a.seconds
    t = clock(s)
    up = ease(t / (0.55 / a.speed))
    out = paint(a.rng, s, lambda t, f: (0.15 + 0.85 * ease(t / 0.6)) * (1.0 * octaves(f, 6200, 1.1) + 0.5 * octaves(f, 1500, 1.2) + 0.25 * octaves(f, 220, 0.8)), 2, same=0.1)
    out *= 0.12 / out.std()
    f = (38 + 64 * up) * a.k ** 0.5 * (1 + 0.004 * np.sin(TAU * 1.1 * t) + 0.002 * np.sin(TAU * 6.3 * t))
    phase = TAU * np.cumsum(f) / RATE
    reel = sum(level * np.sin(h * phase + h) for h, level in ((1, 1.0), (2, 0.8), (3, 0.5), (5, 0.35), (8, 0.22), (13, 0.10)))
    # The reel is not quite round: it rubs once in each turn.
    rub = through(a.rng.normal(size=len(t)), 900, 3800) * np.clip(np.sin(TAU * 1.7 * a.speed * t), 0, 1) ** 5
    out += (0.035 * reel * up + 0.06 * rub * up)[:, None]
    # The arm that puts the tape on the head.
    for at, level in ((0.0, 1.0), (0.075, 0.55)):
        hit = np.zeros(int(0.3 * RATE))
        put(hit, 0, struck(a.rng, 340 * a.k, panel(18), "plastic", longest=0.10), 1.0)
        put(hit, 0, thump(0.12, 132 * a.k, 0.8, 0.07), 0.9)
        put(hit, 0, tick(a.rng, 1400, 8000, 0.010), 0.4)
        put(out, at, edges(hit), 1.7 * level)
    return edges(out, 0.0004, 0.06), 0.0


# ── Paper, pen and chalk ─────────────────────────────────────────────────────────────────────────

def _fibers(a, count=10, low=900, high=8500):
    """Small events of paper: fibers that bend and let go."""
    made = []
    for _ in range(count):
        c = np.exp(a.rng.uniform(np.log(low), np.log(high)))
        n = int(a.rng.uniform(0.0012, 0.0055) * RATE)
        x = through(a.rng.normal(size=n + 96), c * 0.55, min(19000, c * 1.9))[96:]
        made.append(edges(x * dies(np.arange(n) / RATE, n / RATE), 0.0001, 0.0006) / (np.abs(x).max() + 1e-9))
    return made


def paper(a):
    s = a.seconds
    speed = lambda t: swell(t, 0.44 * s, 0.30 * s, 0.32 * s, 2.2)
    x = paint(a.rng, s, lambda t, f: speed(t) * (octaves(f, (1900 + 2300 * speed(t)) * a.k ** 0.4 * a.speed ** 0.3, 1.0) + 0.16 * octaves(f, 380, 0.7)), size=512)
    # The rub of two rough sheets: it catches and lets go many times in a second.
    rub = np.abs(through(a.rng.normal(size=len(x)), 45, 240))
    x *= 0.45 + 0.55 * rub / (rub.mean() + 1e-9) * 0.7
    times = poisson(a.rng, s, lambda q: 90 * speed(q))
    x = x + 0.5 * x.std() * scatter(a.rng, s, times, power_law(a.rng, len(times)), _fibers(a)) * 4
    put(x, 0.86 * s, tick(a.rng, 250, 2200, 0.05), 0.5 * np.abs(x).max())
    return edges(x, 0.006, 0.03), 0.0


def page(a):
    s = a.seconds
    out = a.track(s, 2)
    lift = poisson(a.rng, 0.34 * s, 150)
    put(out, 0, scatter(a.rng, 0.4 * s, lift, power_law(a.rng, len(lift)) * ease(lift / (0.1 * s)), _fibers(a), wide=0.25), 0.55)
    speed = lambda t: swell(t, 0.48 * s, 0.22 * s, 0.17 * s, 2.0)
    air = paint(a.rng, s, lambda t, f: speed(t) * (octaves(f, (520 + 2300 * t / s) * a.k ** 0.5, 0.95) + 0.28 * octaves(f, 4800, 0.8) * speed(t)), 2, same=0.6, size=512)
    flutter = 1 + 0.5 * np.sin(TAU * np.cumsum(26 + 46 * clock(s) / s) / RATE) * ease((clock(s) / s - 0.2) / 0.3)
    out += 0.9 * air * flutter[:, None]
    fall = poisson(a.rng, 0.16 * s, 210)
    put(out, 0.56 * s, scatter(a.rng, 0.22 * s, fall, power_law(a.rng, len(fall)), _fibers(a), wide=0.3), 0.45)
    # The sheet lies down: a little air under it, and the pat of its edge.
    put(out, 0.70 * s, through(a.rng.normal(size=RATE // 8), 130, 800) * dies(clock(0.125), 0.09), 0.55, 0.1)
    put(out, 0.71 * s, tick(a.rng, 1600, 7000, 0.02), 0.28, 0.15)
    return edges(out, 0.002, 0.05), 0.48 * s


def tear(a):
    s = a.seconds
    times = poisson(a.rng, s, lambda t: (150 + 900 * (t / s) ** 1.2) * np.clip((s - t) / (0.06 * s), 0, 1) * ease(t / (0.07 * s) + 0.15))
    x = scatter(a.rng, s, times, power_law(a.rng, len(times), 1.2, 0.02) * (0.55 + 0.45 * times / s), _fibers(a, 16, 1300, 10000))
    rip = paint(a.rng, s, lambda t, f: ease(t / (0.08 * s)) * ease((s - t) / (0.05 * s)) * octaves(f, (1600 + 2300 * t / s) * a.k ** 0.5, 0.85), size=256)
    x = x / (np.abs(x).max() + 1e-9) + 0.07 * rip / rip.std() * slow(a.rng, s, 22, 0.5, 1.0)
    return edges(x + 0.25 * peak(x, 420 * a.k, 0.3), 0.001, 0.02), 0.0


def crumple(a):
    s = a.seconds
    rate = lambda t: 230 * a.speed * (swell(t, 0.28 * s, 0.2 * s, 0.3 * s) + 0.55 * swell(t, 0.66 * s, 0.12 * s, 0.22 * s) + 0.10)
    times = poisson(a.rng, s, rate)
    out = scatter(a.rng, s, times, power_law(a.rng, len(times), 1.25, 0.015), _fibers(a, 18, 1100, 8500), wide=0.35)
    folds = poisson(a.rng, s, lambda t: 0.12 * rate(t))
    big = [edges(peak(x, np.exp(a.rng.uniform(np.log(320), np.log(1200))) * a.k, 0.35, 1.6)[:1200] + 0.35 * x[:1200], 0.0002, 0.003) for x in (np.pad(f, (0, 1400)) for f in _fibers(a, 10, 500, 3000))]
    out += 0.9 * scatter(a.rng, s, folds, power_law(a.rng, len(folds), 1.3, 0.03), big, wide=0.3)
    return edges(out, 0.001, 0.04), 0.0


def _strokes(a, rate, gap):
    """The strokes of a hand that writes: some short ones, some long ones, and now and then the hand moves on."""
    at, rows = 0.0, []
    while at < a.seconds - 0.08:
        long = float(np.clip(a.rng.lognormal(np.log(0.105), 0.45), 0.045, 0.26)) / rate
        rows.append((at, min(long, a.seconds - at), a.rng.uniform(0.6, 1.0)))
        at += long + (a.rng.uniform(0.018, 0.05) if a.rng.uniform() < 0.72 else a.rng.uniform(1.0, 2.0) * gap) / rate
    return rows


def pen(a):
    out = a.track(a.seconds)
    for at, long, level in _strokes(a, a.speed, 0.085):
        turn = a.rng.uniform(0.8, 1.2)

        def shape(t, f):
            v = np.sin(np.pi * np.clip(t / long, 0, 1)) ** 0.7 * (0.75 + 0.25 * np.cos(TAU * t / long * a.rng.randint(1, 3)))
            return v * (octaves(f, (1900 + 1900 * v) * turn * a.k ** 0.4, 0.8) + 0.45 * octaves(f, 620 * turn, 0.6) + 0.12 * octaves(f, 7000, 0.6))
        x = paint(a.rng, long, shape, size=256)
        rub = np.abs(through(a.rng.normal(size=len(x)), 120, 700))
        x *= 0.4 + 0.5 * rub / (rub.mean() + 1e-9)
        put(out, at, edges(x, 0.004, 0.008), 0.5 * level)
        # The tip comes down on the paper and on the table under it.
        put(out, at, struck(a.rng, a.near(310 * a.k), panel(8), "wood", longest=0.05), 0.22 * level)
        put(out, at, tick(a.rng, 1500, 6500, 0.004), 0.30 * level)
    return edges(out, 0.0006, 0.02), 0.0


def chalk(a):
    out = a.track(a.seconds)
    for at, long, level in _strokes(a, 0.8 * a.speed, 0.16):
        turn = a.rng.uniform(0.85, 1.15)
        put(out, at, struck(a.rng, a.near(480 * a.k), panel(16, 0.4), "wood", contact=0.0003, longest=0.11), 0.9 * level)
        put(out, at, struck(a.rng, a.near(1900 * a.k), BAR, "stone", longest=0.05), 0.45 * level)
        put(out, at, tick(a.rng, 1800, 10000, 0.006), 0.55 * level)

        def shape(t, f):
            v = ease(t / 0.012) * ease((long - t) / 0.03) * (0.7 + 0.3 * np.sin(np.pi * t / long))
            return v * (octaves(f, 2700 * turn * a.k ** 0.4, 0.75) + 0.3 * octaves(f, 780, 0.6) + 0.25 * octaves(f, 6200, 0.6))
        x = paint(a.rng, long, shape, size=256)
        # Chalk catches on the board about two hundred times in a second.
        catch = 0.5 + 0.5 * np.sin(TAU * np.cumsum(190 * turn * a.speed * (1 + 0.25 * slow(a.rng, long, 18, -1, 1)[:len(x)])) / RATE)
        put(out, at + 0.004, edges(x * (0.35 + 0.9 * catch ** 2), 0.002, 0.01), 0.55 * level)
    return edges(out, 0.0004, 0.03), 0.0


# ── Small things on a table ──────────────────────────────────────────────────────────────────────

LONG = ("metal", "glass")   # What rings after the last hit.


def _table(a, material, k=1.0, force=1.0):
    """What a small thing lands on."""
    if material == "felt":
        n = int(0.10 * RATE)
        return edges(through(a.rng.normal(size=n), 70, 620) * dies(np.arange(n) / RATE, 0.07) * 0.5 + thump(0.1, 120 * k, 0.4, 0.06)[:n] * 0.5, 0.0012, 0.01)
    f, count, contact = {"wood": (172, 26, 0.00045), "stone": (520, 16, 0.00022), "glass": (640, 22, 0.00018), "metal": (260, 30, 0.00022)}[material]
    return struck(a.rng, a.near(f * k, 0.04), panel(count, 0.47), material, force=force, contact=contact, longest={"wood": 0.09, "stone": 0.07, "glass": 0.25, "metal": 0.45}[material])


def coin(a):
    k, out = a.k, a.track(1.75 / min(1, a.speed), 1)

    def hit(at, level, free):
        put(out, at, struck(a.rng, a.near(4300 * k, 0.012), COIN, "metal", contact=0.00006, tilt=0.15, loose=0.004, longest=free), 0.75 * level)
        put(out, at, _table(a, a.material, 1.3, 1.2), 0.40 * level)
        put(out, at, tick(a.rng, 3000, 15000, 0.003), 0.25 * level)
    at, gap, level = 0.0, 0.215 / a.speed, 1.0
    for n in range(5):
        hit(at, level, 0.42 * 0.8 ** n)
        at += gap
        gap, level = gap * 0.62, level * 0.66
    # Then it spins down: it goes around faster and faster, and lower and lower, and stops.
    start, long = at, 0.62 / a.speed
    u = 0.0
    while u < 1:
        hit(start + u * long, 0.15 * (1 - u) ** 0.35 * a.rng.uniform(0.6, 1.0), 0.10)
        u += 1 / (long * a.speed * (15 + 48 * u ** 1.5))
    return edges(out, 0.0002, 0.05), 0.0


def _die(a, level=1.0):
    x = np.zeros(int((0.30 if a.material not in LONG else 0.75) * RATE))
    put(x, 0, struck(a.rng, a.near(2650 * a.k, 0.07), (1, 1.27, 1.61, 2.02, 2.57, 3.3), "plastic", contact=0.00008, longest=0.045), 1.15)
    put(x, 0, _table(a, a.material, 1.25, 0.8 + 0.5 * level), 0.62)
    put(x, 0, tick(a.rng, 2400, 13000, 0.004), 0.45 * level)
    return edges(x, 0.0001, 0.2 * len(x) / RATE)


def die(a):
    out, at = a.track(0.75 / min(1, a.speed) + (0.5 if a.material in LONG else 0.0)), 0.0
    for gap, level in ((0.0, 1.0), (0.118, 0.52), (0.074, 0.34), (0.047, 0.22), (0.030, 0.13)):
        at += a.near(gap, 0.08) / a.speed
        put(out, at, _die(a, level), level)
    return edges(out, 0.0002, 0.03), 0.0


def dice(a):
    """It rolls for its length, and it comes to rest at the end of it."""
    s, out = a.seconds, a.track(a.seconds + (0.7 if a.material in LONG else 0.12), 2)
    last = s - 0.02
    for n, who in enumerate((-0.12, 0.14)):
        at, gap, rows = 0.02 + 0.05 * n, a.near(0.155, 0.1) / a.speed, []
        while at < 0.80 * last:
            rows.append((at, a.near(max(0.22, 1 - 0.75 * at / s), 0.22)))
            # The steps get shorter as the die loses its speed.
            at += max(0.02, gap * (1 - 0.6 * at / s)) * a.rng.uniform(0.55, 1.3)
        # It rocks from face to face, and settles.
        rest = last - 0.045 * n
        rows += [(rest - back, level) for back, level in ((0.185, 0.42), (0.105, 0.30), (0.050, 0.19), (0.018, 0.10), (0.0, 0.10))]
        for at, level in rows:
            put(out, at, _die(a, level), level * (1 if n == 0 else 0.85), who + 0.08 * a.rng.uniform(-1, 1))
    return edges(out, 0.0003, 0.2 if a.material in LONG else 0.03), 0.0


def card(a):
    s = 0.26 / a.speed
    out = a.track(s + 0.12)
    v = lambda t: swell(t, 0.42 * s, 0.22 * s, 0.16 * s)
    put(out, 0, paint(a.rng, s, lambda t, f: v(t) * octaves(f, (1300 + 3000 * v(t)) * a.k ** 0.5, 0.8), size=256), 0.40)
    # The edge leaves the fingers: a short row of snaps that come faster.
    for n, at in enumerate((0.0, 0.016, 0.029, 0.039)):
        put(out, 0.30 * s + at / a.speed, tick(a.rng, 1800, 11000, 0.006), 0.35 + 0.12 * n)
    put(out, 0.62 * s, struck(a.rng, 540 * a.k, (1, 1.52, 2.1, 2.9, 4.1), "paper", longest=0.045), 0.9)
    put(out, 0.62 * s, tick(a.rng, 900, 8000, 0.016), 0.75)
    put(out, 0.62 * s, thump(0.06, 190, 0.5, 0.04), 0.35)
    return edges(out, 0.001, 0.02), 0.62 * s


# ── Wood, metal, glass, stone ────────────────────────────────────────────────────────────────────

def knock(a):
    def one(k):
        x, material = np.zeros(int(0.7 * RATE)), a.material
        low = a.near({"wood": 98, "metal": 150, "glass": 260, "stone": 210}[material] * a.k, 0.02)
        put(x, 0, struck(a.rng, low, panel(38, 0.33), material, contact=0.00055, tilt=0.12, longest={"wood": 0.20, "metal": 0.6, "glass": 0.4, "stone": 0.12}[material]), 1.0)
        put(x, 0, thump(0.16, 1.25 * low, 0.4, 0.09), 0.40)
        put(x, 0, tick(a.rng, 700, 4600, 0.014), 0.55)
        return edges(x)
    return _run(a, one, 0.185, 0.16, steady=0.72, accent=0.16, rings=0.5 if a.material in LONG else 0.0), 0.0


def clank(a):
    out = a.track(2.2 * a.size ** 0.4)
    f = 265 * a.k
    put(out, 0, struck(a.rng, f, panel(44, 0.371), "metal", force=1.3 * a.speed, contact=0.00022, tilt=0.45, longest=1.25), 1.0)
    put(out, 0, struck(a.rng, 1.71 * f, BAR, "metal", force=1.3 * a.speed, longest=1.6), 0.45)
    put(out, 0.043 / a.speed, struck(a.rng, 1.02 * f, panel(30, 0.371), "metal", contact=0.0003, tilt=0.4, longest=0.8), 0.34)
    put(out, 0.083 / a.speed, struck(a.rng, 1.02 * f, panel(24, 0.371), "metal", contact=0.0003, tilt=0.4, longest=0.6), 0.16)
    put(out, 0, tick(a.rng, 1500, 12000, 0.012), 0.35)
    put(out, 0, thump(0.16, 110 * a.k, 0.8, 0.10), 0.45)
    return edges(out, 0.0002, 0.3), 0.0


def glass(a):
    """A rim has each mode two times, a little apart, so the tone of a glass beats slowly."""
    f = 1080 * a.k
    ratios = np.array(CUP)
    t60 = np.array((3.4, 2.3, 1.5, 0.95, 0.6, 0.4)) * a.size ** 0.4
    level = np.array((1.0, 0.62, 0.42, 0.26, 0.15, 0.09))
    x = ring(3.6, f * ratios, level, t60) + ring(3.6, f * ratios * (1 + np.array((0.0011, 0.0014, 0.0009, 0.0016, 0.001, 0.002))), 0.7 * level, 0.95 * t60)
    edges(x, 0.0004, 0.5)
    put(x, 0, tick(a.rng, 3500, 16000, 0.004), 0.35)
    put(x, 0, struck(a.rng, 3.1 * f, panel(9), "glass", longest=0.09), 0.25)
    return edges(x, 0.0001, 0.5), 0.0


def crack(a):
    s = 1.5
    out = a.track(s, 2)
    put(out, 0, tick(a.rng, 900, 17000, 0.020), 1.0)
    put(out, 0, struck(a.rng, 690 * a.k, panel(40, 0.52), "glass", force=1.6, contact=0.0001, longest=0.12), 0.8)
    put(out, 0, thump(0.08, 260 * a.k, 1.2, 0.05), 0.6)
    for at in (0.013, 0.031, 0.052):
        put(out, at, tick(a.rng, 2500, 16000, 0.008), a.rng.uniform(0.3, 0.6), a.rng.uniform(-0.3, 0.3))
    # The pieces fall.
    shards = [struck(a.rng, np.exp(a.rng.uniform(np.log(2100), np.log(6800))) * a.k, (1, 1.37, 1.93, 2.6), "glass", contact=0.00005, tilt=0.1, longest=a.rng.uniform(0.05, 0.28)) for _ in range(18)]
    times = poisson(a.rng, s - 0.2, lambda t: 190 * a.speed * np.exp(-t * 3.6) * ease(t / 0.03))
    out += 0.34 * scatter(a.rng, s, times, power_law(a.rng, len(times), 1.3, 0.04) * np.exp(-times * 1.2), shards, wide=0.6)
    return edges(out, 0.0002, 0.2), 0.0


def stone(a):
    s = a.seconds
    v = lambda t: ease(t / (0.14 * s)) * ease((s - t) / (0.10 * s)) * (0.82 + 0.18 * np.sin(TAU * 2.1 * t))
    rough = lambda rate: slow(a.rng, s, rate, 0.25, 1.0)
    x = paint(a.rng, s, lambda t, f: v(t) * (octaves(f, 78 * a.k, 0.75) + 0.8 * octaves(f, 310 * a.k, 0.8) + 0.36 * octaves(f, 1400 * a.k ** 0.5, 0.9)), 2, same=0.7, size=512)
    x *= (rough(17 * a.speed) * (0.5 + 0.8 * np.abs(through(a.rng.normal(size=len(x)), 14, 60)) * 4))[:, None]
    grains = [struck(a.rng, np.exp(a.rng.uniform(np.log(380), np.log(2600))) * a.k, panel(7, 0.8), "stone", longest=0.05) for _ in range(14)]
    times = poisson(a.rng, s, lambda t: 170 * a.speed * v(t))
    x += 0.55 * np.abs(x).max() * scatter(a.rng, s, times, power_law(a.rng, len(times), 1.3, 0.02), grains, wide=0.35)
    end = np.zeros((int(0.9 * RATE), 2))
    put(end, 0, thump(0.6, 56 * a.k, 1.2, 0.34), 1.0)
    put(end, 0, struck(a.rng, 135 * a.k, panel(26, 0.8), "stone", contact=0.001, longest=0.24), 0.7)
    put(end, 0, through(a.rng.normal(size=RATE // 4), 180, 1800) * dies(clock(0.25), 0.2), 0.22)
    out = a.track(s + 0.8, 2)
    out[:len(x)] += edges(x, 0.02, 0.05) / np.abs(x).max()
    put(out, 0.94 * s, end, 0.8)
    return edges(np.tanh(out), 0.01, 0.2), 0.0


# ── Machines that a hand moves ───────────────────────────────────────────────────────────────────

def gears(a):
    s = a.seconds
    out = paint(a.rng, s, lambda t, f: 0.10 * octaves(f, 330 * a.k, 0.9) + 0.03 * octaves(f, 2500, 0.9), 2, same=0.7) * (0.6 + 0.4 * np.sin(TAU * 1.3 * a.speed * clock(s)) ** 2)[:, None]
    for rate, f, level, pan, body in ((3.0, 420, 1.0, -0.2, 130), (5.0, 760, 0.6, 0.15, 210), (12.0, 1500, 0.30, 0.3, 420)):
        teeth = []
        for _ in range(7):
            x = np.zeros(int(0.22 * RATE))
            put(x, 0, struck(a.rng, a.near(f * a.k, 0.02), panel(16, 0.41), "metal", contact=0.0003, longest=0.10), 0.7)
            put(x, 0, struck(a.rng, a.near(body * a.k, 0.02), panel(8), "wood", longest=0.07), 0.5)
            put(x, 0, tick(a.rng, 1600, 8000, 0.006), 0.35)
            teeth.append(edges(x))
        times = np.arange(a.rng.uniform(0, 1 / rate), s - 0.02, 1 / (rate * a.speed))
        times = np.clip(times + a.rng.normal(0, 0.004, len(times)), 0, s - 0.02)
        # The wheel is not quite round: each turn has a strong tooth.
        x = scatter(a.rng, s, times, level * (0.6 + 0.4 * (np.arange(len(times)) % 6 == 0)) * a.rng.uniform(0.8, 1, len(times)), teeth)
        put(out, 0, x, 0.6, pan)
    return edges(out, 0.01, 0.05), 0.0


def ratchet(a):
    s = a.seconds
    out, u, at = a.track(s + 0.1), 0.0, 0.0
    while at < s - 0.03:
        x = np.zeros(int(0.12 * RATE))
        put(x, 0, struck(a.rng, a.near(1150 * a.k, 0.015), panel(12, 0.45), "metal", contact=0.0002, longest=0.055), 0.8)
        put(x, 0, struck(a.rng, a.near(360 * a.k, 0.03), panel(8), "metal", longest=0.03), 0.4)
        put(x, 0, tick(a.rng, 2000, 11000, 0.005), 0.6)
        put(x, 0.007, tick(a.rng, 1500, 6000, 0.005), 0.22)
        u = at / s
        put(out, at, edges(x), a.near(0.65 + 0.35 * np.sin(np.pi * u), 0.1))
        at += 1 / (a.speed * (11 + 14 * np.sin(np.pi * np.clip(u, 0, 1)) ** 1.2)) * a.rng.uniform(0.94, 1.06)
    return edges(out, 0.0003, 0.04), 0.0


def lock(a):
    v = a.speed
    out = a.track(0.80 / v + 0.45)
    n = 0.24 / v
    scrape = paint(a.rng, n, lambda t, f: ease(t / 0.03) * ease((n - t) / 0.04) * octaves(f, 4300, 0.7), size=256) * slow(a.rng, n, 45, 0.2, 1.0)
    put(out, 0, scrape, 0.14)
    for k in range(5):
        put(out, (0.05 + 0.042 * k) / v, struck(a.rng, a.near(2700 * a.k, 0.05), BAR, "metal", longest=0.035), 0.22)
        put(out, (0.05 + 0.042 * k) / v, tick(a.rng, 2500, 9000, 0.004), 0.22)
    for at, level in ((0.40, 0.35), (0.47, 0.28), (0.55, 0.40)):
        put(out, at / v, struck(a.rng, a.near(1350 * a.k, 0.04), panel(10), "metal", longest=0.04), level)
        put(out, at / v, tick(a.rng, 1400, 6500, 0.006), 0.6 * level)
    bolt = 0.72 / v
    put(out, bolt - 0.016, tick(a.rng, 1200, 7000, 0.010), 0.35)
    put(out, bolt, struck(a.rng, 250 * a.k, panel(30, 0.4), "metal", contact=0.0005, longest=0.20), 0.95)
    put(out, bolt, struck(a.rng, 120 * a.k, panel(16), "wood", contact=0.0012, longest=0.2), 0.75)
    put(out, bolt, thump(0.18, 92 * a.k, 1.0, 0.11), 0.75)
    put(out, bolt, tick(a.rng, 900, 8000, 0.015), 0.5)
    put(out, bolt + 0.036, struck(a.rng, 310 * a.k, panel(18, 0.4), "metal", longest=0.10), 0.22)
    return edges(out, 0.001, 0.05), bolt


def _latch(a, out, at, level):
    put(out, at, struck(a.rng, a.near(620 * a.k, 0.03), panel(20, 0.4), "metal", contact=0.0003, longest=0.10), 0.8 * level)
    put(out, at, struck(a.rng, 170 * a.k, panel(12), "wood", contact=0.001, longest=0.12), 0.6 * level)
    put(out, at, tick(a.rng, 1300, 9000, 0.010), 0.5 * level)


def door_open(a):
    v = a.speed
    s = 0.36 + 1.15 / v
    out = a.track(s + 0.2)
    _latch(a, out, 0.0, 0.45)
    _latch(a, out, 0.16 / v ** 0.5, 0.8)
    put(out, 0.16 / v ** 0.5, thump(0.16, 96 * a.k, 0.5, 0.10), 0.35)
    # The hinge sticks and slips. Each slip is one short push on the door, and the pushes come faster with the speed, so
    # the creak has a pitch that climbs and falls, and the body of the door has its own tones over it.
    start, long = 0.36, s - 0.46
    u = clock(long) / long
    f = (118 + 150 * np.sin(np.pi * u ** 0.8) ** 2 + 46 * np.sin(TAU * 1.9 * u) * u) * v ** 0.4 * a.k ** 0.5 * (1 + 0.035 * slow(a.rng, long, 14, -1, 1))
    phase = np.cumsum(f) / RATE
    slips = np.flatnonzero(np.diff(np.floor(phase))) / RATE
    push = np.diff(np.hanning(26))
    x = scatter(a.rng, long, slips, 0.55 + 0.45 * np.interp(slips, np.linspace(0, long, 24), a.rng.uniform(0, 1, 24)), [push])
    made = {"wood": ((310, .16), (640, .12), (1080, .09), (1750, .07), (2600, .08), (3700, .10)), "metal": ((520, .03), (940, .02), (1690, .016), (2480, .016), (3900, .02), (5200, .02))}[a.material]
    creak = sum(peak(x, c * a.k ** 0.4, w, g) for (c, w), g in zip(made, (0.6, 0.9, 1.0, 0.8, 0.6, 0.4))) + 0.02 * x
    creak *= np.sin(np.pi * u) ** 0.5 * (0.35 + 0.65 * slow(a.rng, long, 4.5, 0, 1))
    put(out, start, edges(creak / (np.abs(creak).max() + 1e-9), 0.02, 0.06), 0.42)
    put(out, start, paint(a.rng, long, lambda t, f: np.sin(np.pi * t / long) * octaves(f, 180, 0.9)), 0.05)
    return edges(out, 0.0004, 0.08), 0.16 / v ** 0.5


def door_close(a):
    v, made = a.speed, a.material
    slam = 0.44 / v
    out = a.track(slam + 1.2 * a.size ** 0.5)
    put(out, 0, paint(a.rng, slam, lambda t, f: (t / slam) ** 2.2 * (octaves(f, 170 * a.k, 0.9) + 0.4 * octaves(f, 620, 0.8))), 0.16 * v)
    put(out, slam, thump(0.7, 54 * a.k, 1.5, 0.36 * a.size ** 0.5, 34), 1.0)
    put(out, slam, struck(a.rng, {"wood": 70, "metal": 92}[made] * a.k, panel(54, 0.31), made, force=v ** 0.5, contact=0.0009, tilt=0.2, longest={"wood": 0.36, "metal": 1.2}[made]), 1.0)
    put(out, slam, tick(a.rng, 500, 5200, 0.03), 0.5)
    put(out, slam, through(a.rng.normal(size=RATE // 2), 120, 1700) * dies(clock(0.5), 0.17), 0.20)
    _latch(a, out, slam - 0.014, 0.30)
    _latch(a, out, slam + 0.024, 0.45)
    for at in (0.058, 0.094, 0.139):
        put(out, slam + a.near(at, 0.1), struck(a.rng, a.near(240 * a.k), panel(12), made, longest=0.10), 0.16)
    return edges(np.tanh(1.1 * out), 0.004, 0.15), slam


def drawer(a):
    s, v = a.seconds, a.speed
    end = max(0.1, s - 0.22)
    out = a.track(s, 2)
    speed = lambda t: ease(t / (0.18 * end)) * (1 - 0.35 * ease((t - 0.5 * end) / (0.5 * end))) * (t < end)
    roll = paint(a.rng, end, lambda t, f: speed(t) * (octaves(f, 210 * a.k, 0.8) + 0.45 * octaves(f, 900 * a.k, 0.8) + 0.2 * octaves(f, 3400, 0.8)), 2, same=0.8, size=512)
    balls = 0.55 + 0.45 * np.sin(TAU * np.cumsum(38 * v * speed(clock(end))) / RATE) * slow(a.rng, end, 20, 0.3, 1.0)
    put(out, 0, edges(roll * balls[:, None], 0.02, 0.02), 0.42)
    times = poisson(a.rng, end, lambda t: 34 * v * speed(t))
    things = [struck(a.rng, np.exp(a.rng.uniform(np.log(700), np.log(3800))), BAR, ("metal", "wood")[n % 2], longest=0.05) for n in range(8)]
    out[:int(end * RATE)] += 0.16 * scatter(a.rng, end, times, power_law(a.rng, len(times)), things, wide=0.25)[:int(end * RATE)]
    put(out, end - 0.01, thump(0.2, 108 * a.k, 0.9, 0.11), 0.8)
    put(out, end - 0.01, struck(a.rng, 150 * a.k, panel(26, 0.5), a.material, contact=0.001, longest=0.2), 0.9)
    for at in (0.0, 0.022, 0.051):
        put(out, end + at, struck(a.rng, a.near(1500, 0.2), BAR, "metal", longest=0.07), 0.13, a.rng.uniform(-0.3, 0.3))
    return edges(out, 0.004, 0.04), 0.0


def steps(a):
    """A foot: the heel comes down, the foot rolls, and the toe leaves."""
    made = a.material

    def one(k):
        x, high = np.zeros((int(0.62 * RATE), 2)), a.near(a.k, 0.05)
        pan = 0.10 * (-1) ** k
        if made == "snow":
            # Snow is crushed: many grains break under the heel, and then under the toe.
            for at, long, level in ((0.0, 0.15, 1.0), (0.17, 0.20, 0.75)):
                times = poisson(a.rng, long, lambda t: 900 * swell(t, 0.3 * long, 0.2 * long, 0.4 * long) + 30)
                grains = [edges(through(a.rng.normal(size=280), c * 0.7, c * 1.6) * dies(np.arange(280) / RATE, 0.004), 0.0002, 0.001) for c in np.exp(a.rng.uniform(np.log(420), np.log(3800), 14))]
                crunch = scatter(a.rng, long + 0.03, times, power_law(a.rng, len(times), 1.1, 0.06), grains, wide=0.2)
                put(x, at, edges(crunch + 0.6 * through(crunch, None, 900), 0.004, 0.02), 0.55 * level, pan)
                put(x, at, thump(0.12, 72 * high, 0.4, 0.09), 0.30 * level, pan)
            return x
        heel, toe = 0.0, a.near(0.125, 0.06)
        if made == "wood":
            put(x, heel, struck(a.rng, 92 * high, panel(40, 0.22), "wood", contact=0.0009, tilt=0.2, longest=0.20), 1.0, pan)
            put(x, heel, thump(0.2, 88 * high, 0.7, 0.10), 0.45, pan)
            put(x, heel, tick(a.rng, 700, 5600, 0.016), 0.55, pan)
            put(x, toe, struck(a.rng, 130 * high, panel(24, 0.3), "wood", contact=0.0014, longest=0.14), 0.38, pan)
            put(x, toe, tick(a.rng, 900, 5000, 0.02), 0.14, pan)
        else:
            put(x, heel, struck(a.rng, 640 * high, panel(18, 0.6), "stone", contact=0.0004, longest=0.055), 0.8, pan)
            put(x, heel, tick(a.rng, 1100, 9000, 0.014), 0.75, pan)
            put(x, heel, thump(0.12, 120 * high, 0.8, 0.06), 0.55, pan)
            put(x, toe, tick(a.rng, 900, 6500, 0.028), 0.26, pan)
            scuff = paint(a.rng, 0.11, lambda t, f: np.sin(np.pi * t / 0.11) * octaves(f, 2600, 0.9), size=256)
            put(x, toe + 0.01, scuff, 0.10, pan)
        return x
    return _run(a, one, 0.54, 0.50, steady=0.82, accent=0.1), 0.0


# ── Water and fire ───────────────────────────────────────────────────────────────────────────────

def drip(a):
    def one(k):
        x = np.zeros(int(0.5 * RATE))
        radius = a.near(0.0030, 0.10) / a.k
        put(x, 0, tick(a.rng, 2500, 9000, 0.003), 0.10)
        put(x, 0.012, bubble(a.rng, radius, 0.16, 0.32), 1.0)
        put(x, 0.012 + a.near(0.055, 0.2), bubble(a.rng, 0.62 * radius, 0.12), 0.30)
        put(x, 0.012 + a.near(0.105, 0.2), bubble(a.rng, 0.45 * radius, 0.1), 0.12)
        return edges(x)
    return _run(a, one, 0.92, 0.30, steady=0.9), 0.012


def _bubbles(a, seconds, rate, low, high, wide, level=None):
    """Many bubbles. A small one is more likely than a large one, and a large one is louder."""
    count = 26
    radii = np.exp(np.linspace(np.log(low), np.log(high), count))
    grains = [bubble(a.rng, r / a.k, a.rng.uniform(0.05, 0.2)) * (r / high) ** 0.9 for r in radii]
    times = poisson(a.rng, seconds, rate)
    # Grains of a size come as often as its radius to the power of -1.2 says.
    share = radii ** -1.2
    order = a.rng.choice(count, len(times), p=share / share.sum())
    out = np.zeros((int(round(seconds * RATE)), 2))
    strong = power_law(a.rng, len(times), 1.5, 0.05) * (level(times) if level else 1.0)
    for k in range(count):
        own = order == k
        if own.any():
            out += scatter(a.rng, seconds, times[own], strong[own], [grains[k]], wide=wide)
    return out


def pour(a):
    """The air over the water in a glass gets shorter, so its tone goes up as the glass fills."""
    s = a.seconds
    t = clock(s)
    level = lambda q: ease(q / 0.09) * ease((s - q) / 0.14)
    wash = paint(a.rng, s, lambda t, f: level(t) * (octaves(f, 1500, 1.0) + 0.25 * octaves(f, 5200, 0.8)), 2, same=0.7, size=512)
    x = 0.16 * wash / wash.std() * slow(a.rng, s, 16, 0.6, 1.0)[:, None] + 1.5 * _bubbles(a, s, lambda q: 330 * a.speed * level(q), 0.0009, 0.0052, 0.2)
    # A tube that is closed at one end: its lowest tone is c / 4L, and L goes from 17 cm to 6 cm.
    f = 343 / 4 / (0.17 - 0.11 * ease(t / s * 0.95)) * a.k
    tube = np.zeros_like(x)
    for side in range(2):
        for over, gain in ((1, 1.0), (3, 0.4)):
            size = 2048
            for at in range(0, len(x), size // 2):
                part = x[max(0, at - 4096):at + size, side]
                c = f[min(at + size // 4, len(f) - 1)] * over
                got = peak(part, c, 0.07, 2.2 * gain)[-(len(x[at:at + size])):]
                n = len(got)
                window = np.ones(n) if at == 0 else np.hanning(size)[:n] if n == size else np.hanning(size)[:n]
                tube[at:at + n, side] += got * window
    return edges(0.6 * x + tube, 0.004, 0.05), 0.0


def splash(a):
    s = 1.9 * a.size ** 0.3
    out = a.track(s, 2)
    slap = paint(a.rng, 0.5, lambda t, f: dies(t, 0.16) * octaves(f, 900 * a.k ** 0.5, 1.2) + 0.35 * dies(t, 0.4) * octaves(f, 4200, 0.8), 2, same=0.6, size=256)
    put(out, 0, edges(slap / slap.std(), 0.0008, 0.1), 0.20)
    put(out, 0, thump(0.2, 90 * a.k, 1.1, 0.12), 0.9)
    # The hole in the water closes on a large bubble.
    put(out, 0.075 * a.size, bubble(a.rng, 0.0145 / a.k, 0.35, 0.34), 1.0)
    put(out, 0.15 * a.size, bubble(a.rng, 0.0095 / a.k, 0.25), 0.55, 0.15)
    spray = paint(a.rng, s, lambda t, f: swell(t, 0.20, 0.12, 0.35, 1.3) * (octaves(f, 3600, 0.9) + 0.5 * octaves(f, 1100, 0.8)), 2, same=0.3, size=512)
    put(out, 0, spray / spray.std(), 0.055)
    out += 1.1 * _bubbles(a, s, lambda t: 520 * a.speed * np.exp(-t * 3.0) * ease((t - 0.03) / 0.1), 0.0011, 0.0062, 0.55)
    return edges(out, 0.0006, 0.2), 0.0


def waves(a):
    """Each wave gathers, breaks, and runs back over the sand."""
    s, period = a.seconds, 6.5 / a.speed
    count = int(s / period) + 3
    rows = [(period * (k - 0.62 + a.rng.uniform(-0.10, 0.10)), a.rng.uniform(0.6, 1.0)) for k in range(count)]

    def shape(t, f):
        out = 0.14 * octaves(f, 110, 1.0)
        for at, big in rows:
            q = (t - at) / period
            gather, fall, back = swell(q, 0.40, 0.20, 0.10), swell(q, 0.45, 0.05, 0.17, 1.3), swell(q, 0.72, 0.16, 0.20)
            out = out + big * (0.8 * gather * octaves(f, 150 * a.k, 0.9) + fall * (0.9 * octaves(f, 480 * a.k, 1.2) + 0.5 * octaves(f, 2400, 1.0)) + back * 0.30 * octaves(f, 4600, 0.75))
        return out
    return edges(paint(a.rng, s, shape, 2, size=1024, same=0.3), 0.05, 0.1), 0.0


def river(a):
    s = a.seconds
    flow = paint(a.rng, s, lambda t, f: 0.30 * octaves(f, 420 * a.k, 0.9) + 0.22 * octaves(f, 1500, 0.8) + 0.06 * octaves(f, 5200, 0.8), 2, same=0.2)
    x = 0.15 * flow / flow.std() + 1.5 * _bubbles(a, s, 190 * a.speed, 0.0012, 0.0062, 0.8)
    return edges(x, 0.02, 0.05), 0.0


def rain(a):
    """Far drops are a hiss. Near drops are small events on what they fall on, and some fall on a leaf or a sill."""
    s, heavy = a.seconds, a.speed * a.size
    seed = a.rng.randint(1 << 30)
    sheet = paint(a.rng, s, lambda t, f: wander(np.random.RandomState(seed), t, 0.5, 0.7, 1.0) * (0.55 * octaves(f, 6000, 0.9) + 0.35 * octaves(f, 1700, 1.0) + 0.14 * octaves(f, 260, 0.9)), 2, same=0.12)

    def drops(low, high, count, long):
        made = []
        for c in np.exp(a.rng.uniform(np.log(low), np.log(high), count)):
            n = int(a.rng.uniform(0.4, 1.0) * long * RATE)
            g = through(a.rng.normal(size=n + 64), c * 0.6, min(18000, c * 1.6))[64:] * dies(np.arange(n) / RATE, n / RATE)
            made.append(edges(g, 0.0002, 0.001) / (np.abs(g).max() + 1e-9))
        return made
    x = 0.075 * sheet / sheet.std()
    for rate, level, grains in ((150, 0.30, drops(1500, 7500, 18, 0.006)), (16, 0.75, drops(700, 4200, 14, 0.016))):
        times = poisson(a.rng, s, rate * heavy)
        x += level * scatter(a.rng, s, times, power_law(a.rng, len(times), 1.2, 0.02), grains, wide=0.9)
    sills = poisson(a.rng, s, 3.0 * heavy)
    x += 0.30 * scatter(a.rng, s, sills, power_law(a.rng, len(sills), 1.2, 0.05), [struck(a.rng, a.near(520 * a.k, 0.4), panel(8), ("wood", "metal")[n % 2], longest=0.06) for n in range(8)], wide=0.8)
    x += 0.10 * _bubbles(a, s, 30 * heavy, 0.0012, 0.003, 0.8)
    return edges(x, 0.02, 0.05), 0.0


def fire(a):
    s, seed = a.seconds, a.rng.randint(1 << 30)
    lap = lambda t: wander(np.random.RandomState(seed), t, 5.5 * a.speed, 0.35, 1.0)
    x = paint(a.rng, s, lambda t, f: lap(t) ** 2 * (0.9 * octaves(f, 70 * a.k, 0.8) + 0.5 * octaves(f, 240 * a.k, 0.8)) + 0.34 * lap(t) * octaves(f, 1900, 1.2), 2, same=0.4)
    x *= 0.085 / x.std()
    grains = []
    for n in range(22):
        c = np.exp(a.rng.uniform(np.log(700), np.log(7000)))
        long = int(a.rng.uniform(0.0015, 0.012) * RATE)
        g = through(a.rng.normal(size=long + 64), c * 0.5, min(18000, c * 1.9))[64:] * dies(np.arange(long) / RATE, long / RATE)
        grains.append(edges(g, 0.0001, 0.001) / (np.abs(g).max() + 1e-9))
    # Crackles come in groups: one split of the wood makes some more.
    first = poisson(a.rng, s, 6.5 * a.speed)
    times = np.concatenate([first, *[t + np.cumsum(a.rng.exponential(0.022, a.rng.randint(0, 9))) for t in first]])
    times = times[times < s - 0.02]
    x += 0.85 * scatter(a.rng, s, times, power_law(a.rng, len(times), 1.05, 0.004), grains, wide=0.45)
    pops = poisson(a.rng, s, 0.9 * a.speed)
    wood = [struck(a.rng, a.near(330 * a.k, 0.3), panel(10), "wood", longest=0.07) for _ in range(6)]
    x += 0.30 * scatter(a.rng, s, pops, power_law(a.rng, len(pops), 1.2, 0.1), wood, wide=0.3)
    return edges(x, 0.02, 0.05), 0.0


# ── People ───────────────────────────────────────────────────────────────────────────────────────

def heartbeat(a):
    gap = 60 / 66 / a.speed

    def sound(f, t60, drop):
        x = np.zeros(int(0.42 * RATE))
        put(x, 0, thump(0.34, f, drop, t60, 22), 1.0)
        put(x, 0.004, thump(0.3, 2.1 * f, 0.5, 0.6 * t60, 22), 0.62)
        put(x, 0.004, thump(0.2, 3.4 * f, 0.4, 0.4 * t60, 26), 0.26)
        n = int(0.10 * RATE)
        put(x, 0, through(a.rng.normal(size=n), 60, 380) * np.hanning(n), 0.55)
        return edges(through(x, 22, 700), 0.005, 0.05)
    out, at = a.track(a.seconds, 2), 0.0
    while at < a.seconds - 0.4:
        put(out, at, sound(44 * a.k, 0.24, 0.5), 1.0)
        put(out, at + min(0.32, 0.36 * gap), sound(58 * a.k, 0.16, 0.45), 0.66)
        at += a.near(gap, 0.02)
    return edges(out, 0.004, 0.05), 0.0


def breath(a):
    """Air through a throat and a mouth: in, and out with a lower and longer one."""
    s = a.seconds
    out = a.track(s, 2)
    for at, long, level, mouth in ((0.0, 0.40, 0.8, ((880, 0.30), (1650, 0.22), (2900, 0.20), (5200, 0.5))), (0.46, 0.54, 1.0, ((620, 0.32), (1180, 0.24), (2500, 0.22), (3900, 0.5)))):
        n = long * s
        rise = 0.45 if at == 0 else 0.24
        v = lambda t: swell(t, rise * n, 0.30 * n, 0.36 * n, 2.0) * ease(t / (0.1 * n)) * ease((n - t) / (0.15 * n))
        x = paint(a.rng, n, lambda t, f: v(t) * (sum(g * octaves(f, c * a.k ** 0.6 * (0.94 + 0.12 * v(t)), w) for (c, w), g in zip(mouth, (1.0, 0.7, 0.55, 0.30))) + 0.05), 2, same=0.8, size=1024)
        put(out, at * s, x, level)
    return edges(out, 0.02, 0.05), 0.0


def crowd(a):
    """A room full of people who talk. No word can be heard: each voice is a throat and a mouth that moves from vowel to
    vowel, and there are many of them, near and far."""
    s = a.seconds
    vowels = np.array(((730, 1090, 2440), (530, 1840, 2480), (270, 2290, 3010), (570, 840, 2410), (300, 870, 2240), (640, 1190, 2390), (490, 1350, 1690)))
    t = clock(s)[::2]
    n, out = len(t), np.zeros((len(t), 2))
    for voice in range(26):
        rng = np.random.RandomState(a.rng.randint(1 << 30))
        woman = rng.uniform() < 0.5
        base = rng.uniform(165, 235) if woman else rng.uniform(88, 140)
        rate = rng.uniform(3.6, 5.6) * a.speed
        grid = np.arange(0, s + 1, 1 / rate) + rng.uniform(-0.03, 0.03, len(np.arange(0, s + 1, 1 / rate)))
        # A person speaks for some seconds, and listens for some.
        turn = np.repeat(rng.uniform(0, 1, len(grid) // 9 + 2) > 0.36, 9)[:len(grid)]
        syllable = np.interp(t, grid, turn * rng.uniform(0.35, 1.0, len(grid)))
        shape = np.abs(np.sin(np.pi * (np.interp(t, grid, np.arange(len(grid))) % 1))) ** 0.7
        pitch = base * a.k ** 0.5 * 2 ** (np.interp(t, grid, rng.normal(0, 2.2, len(grid))) / 12)
        which = rng.randint(0, len(vowels), len(grid))
        scale = 1.12 if woman else 0.97
        forms = [np.interp(t, grid, vowels[which, k] * scale * rng.uniform(0.95, 1.05)) for k in range(3)]
        phase = TAU * np.cumsum(pitch) / (RATE / 2) + rng.uniform(0, 6)
        x = np.zeros(n)
        for h in range(1, int(3800 / base) + 1):
            f = h * pitch
            level = h ** -0.45 * sum(g / (1 + ((f - c) / w) ** 2) for c, w, g in zip(forms, (90, 120, 170), (1.0, 0.75, 0.45)))
            x += level * np.sin(h * phase + h * h)
        x += 0.10 * through(rng.normal(size=n), 2200 / 2, 7000 / 2) * shape
        x *= syllable * shape
        away = rng.uniform(0.25, 1.0)
        x = through(x, 190 / 2, (2200 + 6500 * away ** 2) / 2, order=1)
        pan = rng.uniform(-0.95, 0.95)
        out[:, 0] += away * x * np.cos((pan + 1) * np.pi / 4)
        out[:, 1] += away * x * np.sin((pan + 1) * np.pi / 4)
    # The room makes one sound of them all.
    rng = np.random.RandomState(a.rng.randint(1 << 30))
    q = clock(1.3)[::2]
    tail = through(rng.normal(size=(len(q), 2)), 150 / 2, 5200 / 2) * dies(q, 1.2)[:, None]
    tail /= np.sqrt(np.sum(tail ** 2, axis=0))
    for side in range(2):
        out[:, side] = 0.55 * out[:, side] + 0.95 * oaconvolve(out[:, side] * 0.6 + out[:, 1 - side] * 0.4, tail[:, side])[:n]
    out = resample_poly(out, 2, 1, axis=0)[:int(round(s * RATE))]
    air = paint(a.rng, s, lambda t, f: octaves(f, 420, 1.3), 2, same=0.2)[:len(out)]
    return edges(out / out.std() + 0.22 * air / air.std(), 0.05, 0.1), 0.0


# ── Machines and places ──────────────────────────────────────────────────────────────────────────

def station(a):
    """The bell on the platform of a station: bronze, with a hum under its tone and a third that is minor."""
    f = 520 * a.k
    t60 = np.array((4.6, 3.4, 2.6, 1.9, 1.7, 1.1, 1.0, 0.8, 0.5, 0.32)) * a.size ** 0.5
    level = np.array((0.30, 0.55, 0.50, 0.28, 1.0, 0.32, 0.25, 0.42, 0.26, 0.14))

    def one(k):
        x = ring(4.2, f * np.array(BELL), level * a.rng.uniform(0.8, 1.1, 10), t60) + ring(4.2, f * np.array(BELL) * 1.0016, 0.5 * level, 0.9 * t60)
        put(x, 0, tick(a.rng, 2500, 12000, 0.008), 0.6)
        put(x, 0, struck(a.rng, 3.2 * f, panel(12), "metal", longest=0.12), 0.4)
        return edges(x, 0.0004, 0.4)
    out, at = a.track(a.seconds, 2), 0.0
    while at == 0 or at < a.seconds - 1.6:
        put(out, at, one(0), a.near(1.0, 0.06))
        at += 0.62 / a.speed
    return edges(out, 0.0003, 0.5), 0.0


def train(a):
    """A train goes by from the left to the right. Each wheel hits the joint of the rail, two and two for each bogie."""
    s, near, v = a.seconds, 5.5, 24.0 * a.speed
    x_of = lambda t: v * (t - s / 2)
    # The train is long: what is heard is the nearest of its cars.
    half = 0.17 * s * v
    away = lambda t: np.sqrt(near ** 2 + np.maximum(0, np.abs(x_of(t)) - half) ** 2)
    level = lambda t: (near / away(t)) ** 0.95
    ratio = lambda t: 1 / (1 + v * np.sign(x_of(t)) * np.sqrt(np.maximum(0, 1 - (near / away(t)) ** 2)) / 343)

    def shape(t, f):
        g = level(t)
        return g * (1.0 * octaves(f, 62 * a.k, 0.8) + 0.75 * octaves(f, 240 * a.k * ratio(t), 0.9) + 0.45 * g * octaves(f, 900 * ratio(t), 0.8) + 0.30 * g ** 1.8 * octaves(f, 3300 * ratio(t), 0.8))
    x = paint(a.rng, s, shape)
    x *= slow(a.rng, s, 9, 0.75, 1.1)
    x /= np.abs(x).max()
    t = clock(s)
    squeal = sum(gain * np.sin(TAU * np.cumsum(c * a.k ** 0.5 * ratio(t) * (1 + 0.004 * slow(a.rng, s, 12, -1, 1))) / RATE) for c, gain in ((2130, 1.0), (3370, 0.5), (4410, 0.3)))
    x += 0.035 * squeal * level(t) ** 2.2 * slow(a.rng, s, 5, 0, 1) ** 2
    hits = np.zeros(len(x))
    wheels = []
    for _ in range(8):
        w = np.zeros(int(0.4 * RATE))
        put(w, 0, struck(a.rng, a.near(205 * a.k, 0.04), panel(26, 0.33), "metal", contact=0.0009, longest=0.16), 0.8)
        put(w, 0, thump(0.2, 72 * a.k, 1.0, 0.13), 1.0)
        put(w, 0, tick(a.rng, 700, 6000, 0.02), 0.4)
        wheels.append(edges(w))
    car, axles = 24.0 / v, np.array((2.2, 4.7, 18.2, 20.7)) / v
    times = np.concatenate([axles + k * car for k in range(int(s / car) + 1)])
    times = times[times < s - 0.05]
    hits = scatter(a.rng, s, times, level(times) ** 1.15 * a.rng.uniform(0.75, 1.0, len(times)), wheels)
    x += 1.5 * hits
    place = (np.clip(x_of(t) / (near + half), -1, 1) * 0.75 + 1) * np.pi / 4
    # The low of a train has no side.
    low = through(x, None, 150)
    out = np.stack([(x - low) * np.cos(place), (x - low) * np.sin(place)], axis=1) + 0.7 * low[:, None]
    return edges(np.tanh(1.1 * out), 0.08 * s, 0.10 * s), s / 2


def engine(a):
    """A motor with four cylinders: a push for each stroke, and the body and the pipe that they shake."""
    s = a.seconds
    t = clock(s)
    f = 26.0 * a.speed * a.k ** 0.5 * (1 + 0.012 * slow(a.rng, s, 3, -1, 1) + 0.004 * slow(a.rng, s, 22, -1, 1))
    phase = TAU * np.cumsum(f) / RATE
    push = sum(level * np.sin(h * phase + h * h) for h, level in ((0.5, 0.35), (1, 1.0), (1.5, 0.40), (2, 0.85), (2.5, 0.3), (3, 0.55), (4, 0.6), (5, 0.35), (6, 0.36), (8, 0.28), (10, 0.18), (12, 0.14), (16, 0.10), (20, 0.06)))
    push = np.tanh(0.8 * push)
    rough = through(a.rng.normal(size=len(t)), 90, 2600) * (0.5 + 0.5 * np.sin(phase * 2)) ** 3
    x = push + 0.20 * rough
    x = 0.5 * x + sum(peak(x, c, w, g) for c, w, g in ((95, 0.5, 0.9), (210, 0.35, 0.7), (520, 0.3, 0.4), (1300, 0.4, 0.22)))
    side = paint(a.rng, s, lambda t, f: 0.05 * octaves(f, 700, 1.2) + 0.02 * octaves(f, 3800, 0.9), 2, same=0.1)
    return edges(through(x, 24, 4200)[:, None] / x.std() + 0.5 * side / side.std() * 0.16, 0.03, 0.05), 0.0


def servers(a):
    """A room of machines: fans that turn almost together, the air that they move, and a disk now and then."""
    s = a.seconds
    t = clock(s)
    out = paint(a.rng, s, lambda t, f: 0.55 * octaves(f, 380 * a.k, 1.2) + 0.34 * octaves(f, 1700, 1.0) + 0.14 * octaves(f, 6000, 0.8) + 0.4 * octaves(f, 85, 0.7), 2, same=0.2)
    out /= out.std()
    for k in range(9):
        f = 233 * a.k * a.speed ** 0.5 * (1 + a.rng.normal(0, 0.012)) * (1.0 if k < 6 else 1.5)
        wave = sum(g * np.sin(TAU * f * h * t + a.rng.uniform(0, 6) + 0.3 * np.sin(TAU * 0.13 * t + k)) for h, g in ((1, 1.0), (2, 0.5), (3, 0.16), (5, 0.06)))
        put(out, 0, wave * (1 + 0.15 * np.sin(TAU * a.rng.uniform(0.1, 0.4) * t)), 0.17, a.rng.uniform(-0.8, 0.8))
    hum = sum(g * np.sin(TAU * 60 * h * t + h) for h, g in ((1, 0.6), (2, 1.0), (4, 0.4), (6, 0.18)))
    out += 0.10 * hum[:, None]
    seeks = poisson(a.rng, s, 1.3)
    ticks = [edges(struck(a.rng, a.near(1400, 0.2), panel(8), "plastic", longest=0.02)) for _ in range(6)]
    out += 0.22 * scatter(a.rng, s, np.concatenate([seeks, seeks + 0.031, seeks + 0.055])[: 3 * len(seeks)], a.rng.uniform(0.3, 1, 3 * len(seeks)), ticks, wide=0.7)
    return edges(out, 0.05, 0.1), 0.0


def buzz(a):
    """The hum of the mains through something loose: twice the mains, all its overtones, and a contact that is not sure."""
    s = a.seconds
    t = clock(s)
    phase = TAU * 120 * a.k * t
    x = sum(np.sin(h * phase + 0.7 * h) * h ** -0.85 / (1 + (h / 26) ** 2) for h in range(1, 60) if 120 * a.k * h < 12000)
    gate = 0.72 + 0.28 * slow(a.rng, s, 11 * a.speed, 0, 1)
    flick = poisson(a.rng, s, 2.6 * a.speed)
    for at in flick:
        n = int(a.rng.uniform(0.015, 0.06) * RATE)
        b = int(at * RATE)
        gate[b:b + n] *= a.rng.uniform(0.15, 0.6)
    gate = through(gate, None, 120, order=1)
    hiss = through(a.rng.normal(size=len(t)), 2500, 9000) * np.abs(np.sin(phase / 2)) ** 6
    return edges(np.tanh(0.8 * x) * gate + 0.10 * hiss * gate, 0.01, 0.03), 0.0


def spark(a):
    s = a.seconds
    out = a.track(s, 2)
    bursts = np.concatenate([[0.0], poisson(a.rng, max(0.01, s - 0.1), 5.0 * a.speed)])
    for at in bursts:
        long = float(a.rng.uniform(0.03, 0.13))
        times = poisson(a.rng, long, lambda t: 2600 * np.exp(-t * 14))
        grains = [edges(through(a.rng.normal(size=160), c * 0.5, min(19000, c * 2.0))[40:] * dies(np.arange(120) / RATE, 0.0016), 0.00005, 0.0004) for c in np.exp(a.rng.uniform(np.log(1800), np.log(9000), 12))]
        x = scatter(a.rng, long, times, power_law(a.rng, len(times), 1.2, 0.03), grains)
        arc = np.sin(TAU * 120 * a.k * clock(long)) ** 8
        put(out, at, edges(x * (0.55 + 0.45 * arc) + 0.06 * np.sign(np.sin(TAU * 120 * a.k * clock(long))) * dies(clock(long), long), 0.0001, 0.005), a.near(1.0 if at == 0 else 0.7, 0.2), a.rng.uniform(-0.25, 0.25))
    put(out, 0, tick(a.rng, 700, 16000, 0.012), 0.8)
    return edges(out, 0.0001, 0.04), 0.0


def data(a):
    """Short tones of a machine that counts. They keep to a few pitches, so a row of them is a pattern and not a noise."""
    def one(k):
        long = float(a.rng.choice((0.022, 0.034, 0.05)))
        t = clock(long + 0.02)
        f = 1046.5 * a.k * 2 ** (float(a.rng.choice((0, 3, 5, 7, 10, 12, 15))) / 12)
        bend = a.rng.choice((-0.10, 0.0, 0.0, 0.14))
        phase = TAU * np.cumsum(f * (1 + bend * t / long)) / RATE
        x = (np.sin(phase + 0.9 * np.sin(2.01 * phase) * dies(t, 0.03)) + 0.2 * np.sin(3 * phase)) * np.clip((long - t) / 0.008, 0, 1) * dies(t, 0.22)
        return np.stack([x, x], axis=1) * np.array((1.0 - 0.35 * (k % 2), 0.65 + 0.35 * (k % 2)))
    return _run(a, lambda k: edges(one(k), 0.0015, 0.006), 0.062, 0.05, steady=0.75, accent=0.2), 0.0


def radio(a):
    s, seed = a.seconds, a.rng.randint(1 << 30)
    t = clock(s)
    fade_ = wander(np.random.RandomState(seed), t, 2.2 * a.speed, 0.3, 1.0)
    x = through(a.rng.normal(size=len(t)), 350, 4400, order=3) * (0.45 + 0.75 * fade_)
    times = poisson(a.rng, s, 60)
    x += 1.6 * scatter(a.rng, s, times, power_law(a.rng, len(times), 1.2, 0.01), [edges(through(a.rng.normal(size=220), 500, 5200) * dies(np.arange(220) / RATE, 0.004)) for _ in range(6)])
    # Two stations that are near each other whistle at the difference of them, and the whistle moves with the dial.
    sweep = 400 + 2100 * np.abs(wander(np.random.RandomState(seed + 1), t, 1.1 * a.speed, -1, 1))
    x += 0.42 * np.sin(TAU * np.cumsum(sweep * a.k ** 0.5) / RATE) * wander(np.random.RandomState(seed + 2), t, 1.6, 0, 1) ** 2
    hum = np.sign(np.sin(TAU * 120 * t)) * 0.05
    return edges(through(np.tanh(0.7 * (x + hum)), 120, 5000, order=3), 0.004, 0.03), 0.0


def radar(a):
    def one(k):
        x = np.zeros((int(1.3 * RATE), 2))
        for at, level, pan in ((0.0, 1.0, 0.0), (0.21, 0.26, -0.4), (0.42, 0.10, 0.4)):
            t = clock(0.30)
            f = 1318.5 * a.k
            blip = (np.sin(TAU * f * t) + 0.22 * np.sin(TAU * 2 * f * t) + 0.08 * np.sin(TAU * 3.01 * f * t)) * dies(t, 0.26)
            put(x, at, edges(blip, 0.003, 0.05), 0.8 * level, pan)
        sweep = paint(a.rng, 1.1, lambda t, f: swell(t, 0.02, 0.02, 0.36, 1.0) * octaves(f, 900 + 1400 * t, 0.35), 2, same=0.3)
        put(x, 0, edges(sweep / sweep.std(), 0.002, 0.5), 0.030)
        return edges(x, 0.002, 0.1)
    return _run(a, one, 1.5, 0.5, steady=1.0, accent=0.02), 0.0


def sonar(a):
    """A ping under water: one clear tone, a little lower at its end, and the sea that gives it back."""
    def one(k):
        s = 4.2
        t = clock(s)
        f = 1180 * a.k
        phase = TAU * np.cumsum(f * (1 - 0.012 * ease(t / 0.4))) / RATE
        ping = (np.sin(phase) + 0.10 * np.sin(2 * phase)) * dies(t, 0.85)
        out = np.stack([ping, ping], axis=1)
        for side in range(2):
            rng = np.random.RandomState(a.rng.randint(1 << 30))
            tail = np.sin(phase + 1.6 * slow(rng, s, 3.5, -1, 1)) * dies(t, 3.6) * ease(t / 0.16) * slow(rng, s, 6, 0.3, 1.0)
            out[:, side] += 0.26 * tail
            late = int((1.15 + 0.02 * side) * RATE)
            out[late:, side] += 0.10 * ping[:-late] * 0.9
        deep = paint(a.rng, s, lambda t, f: dies(t, 3.0) * octaves(f, 180, 0.9), 2, same=0.2)
        return edges(out + 0.02 * deep / deep.std(), 0.004, 1.0)
    return _run(a, one, 3.0, 2.2, steady=1.0, accent=0.02), 0.0


def clock_(a):
    """The escapement of a clock: it stops a wheel two times in each swing, and its two sides do not sound the same."""
    out, pace = a.track(a.seconds, 2), 0.5 / a.speed
    for k in range(max(1, int((a.seconds - 0.12) / pace) + 1)):
        x, high = np.zeros(int(0.24 * RATE)), (1.0 if k % 2 == 0 else 0.86) * a.k
        for at, level in ((0.0, 0.55), (0.014, 1.0), (0.023, 0.35)):
            put(x, at, struck(a.rng, a.near(2350 * high, 0.006), (1, 1.52, 2.31, 3.6), "metal", longest=0.045), 0.55 * level)
            put(x, at, struck(a.rng, a.near(540 * high, 0.01), panel(12, 0.5), "wood", contact=0.0003, longest=0.09), 0.75 * level)
            put(x, at, tick(a.rng, 2500, 9000, 0.003), 0.35 * level)
        put(out, k * pace, edges(x), a.near(1.0 if k % 2 == 0 else 0.85, 0.03))
    return edges(out, 0.0002, 0.03), 0.014


def alarm(a):
    out, pace = a.track(a.seconds, 2), 0.36 / a.speed
    k = 0
    while k == 0 or (k + 0.7) * pace < a.seconds:
        t = clock(0.82 * pace)
        f = (880.0 if k % 2 == 0 else 698.5) * a.k
        wave = sum(np.sin(TAU * f * h * t + h) / h * (1 / (1 + (f * h / 3000) ** 2)) for h in (1, 3, 5, 7, 9))
        x = edges(np.tanh(1.4 * wave), 0.006, 0.03)
        put(out, k * pace, x, 1.0)
        k += 1
    return edges(out, 0.002, 0.03), 0.0


# ── Tones ────────────────────────────────────────────────────────────────────────────────────────

def _mallet(f, seconds, soft=1.0):
    """A bar of wood over a tube, and a little glass on top."""
    t = clock(seconds)
    x = np.sin(TAU * f * t) * dies(t, 0.75 * seconds) + 0.22 * np.sin(TAU * 3.99 * f * t) * dies(t, 0.28 * seconds) + 0.10 * np.sin(TAU * 2 * f * t) * dies(t, 0.5 * seconds)
    x += 0.05 * np.sin(TAU * 9.9 * f * t) * dies(t, 0.06) * (9.9 * f < 18000)
    return edges(x, 0.0035 * soft, 0.06)


def success(a):
    out, root = a.track(2.0, 2), 587.33 * a.k
    for k, (step, level) in enumerate(((0, 0.75), (7, 0.85), (12, 1.0))):
        at = 0.105 * k / a.speed
        for side, cents in ((-0.5, -3), (0.5, 3)):
            put(out, at, _mallet(root * 2 ** ((step + cents / 100) / 12), 1.5), 0.5 * level, side)
        put(out, at, _mallet(root * 2 ** (step / 12) / 2, 0.8), 0.22 * level)
    put(out, 0.21 / a.speed, _mallet(root * 2 ** (16 / 12), 1.4), 0.22, 0.2)
    return edges(out, 0.002, 0.3), 0.0


def failure(a):
    out, root = a.track(1.5, 2), 293.66 * a.k
    for k, (step, level) in enumerate(((0, 0.9), (-5.0, 1.0))):
        at = 0.19 * k / a.speed
        t = clock(0.85)
        for cents, side in ((-9, -0.5), (9, 0.5)):
            f = root * 2 ** ((step + cents / 100) / 12) * (1 - 0.010 * ease(t / 0.5))
            phase = TAU * np.cumsum(f) / RATE
            wave = sum(np.sin(h * phase + h) / h ** 1.2 / (1 + (f * h / 900) ** 2) for h in range(1, 9))
            put(out, at, edges(wave * dies(t, 0.55 + 0.15 * k), 0.006, 0.1), 0.5 * level, side)
        put(out, at, thump(0.25, 0.5 * root * 2 ** (step / 12), 0.15, 0.2), 0.55 * level)
        put(out, at, tick(a.rng, 300, 1800, 0.02), 0.12)
    return edges(out, 0.002, 0.2), 0.0


def shimmer(a):
    """Small lights: many high bells, up and then down, and the air around them."""
    s = a.seconds
    out = a.track(s, 2)
    ladder = np.array((0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28))
    count = int(26 * s / 2.2 * a.speed ** 0.5)
    for k in range(count):
        u = k / count
        step = ladder[int(np.clip(1 + 10.5 * np.sin(np.pi * min(1, u * 1.15)) + a.rng.uniform(-1.6, 1.6), 0, len(ladder) - 1))]
        f = 1174.66 * a.k * 2 ** (step / 12)
        long = a.rng.uniform(0.5, 1.15)
        t = clock(long)
        x = (np.sin(TAU * f * t) * dies(t, 0.85 * long) + 0.35 * np.sin(TAU * 2.756 * f * t) * dies(t, 0.3 * long) * (2.756 * f < 17000) + 0.5 * np.sin(TAU * f * 1.0023 * t) * dies(t, 0.8 * long))
        put(out, 0.72 * s * u ** 1.1 + a.rng.uniform(0, 0.02), edges(x, 0.002, 0.05), a.rng.uniform(0.35, 1.0) * (0.5 + 0.5 * np.sin(np.pi * min(1, u + 0.12))), a.rng.uniform(-0.75, 0.75))
    air = paint(a.rng, s, lambda t, f: swell(t, 0.35 * s, 0.22 * s, 0.4 * s) * octaves(f, 7200, 0.55), 2, same=0.1)
    out += 0.16 * air / air.std() * out.std()
    return edges(out, 0.01, 0.25 * s), 0.0


MAKERS = {name: globals()[name.replace("-", "_") + ("_" if name in ("pass", "clock") else "")] for name, about in checks.SOUND_EFFECTS.items() if "kind" in about}


# ── One sound ────────────────────────────────────────────────────────────────────────────────────

def chance(*key):
    return np.random.RandomState(zlib.crc32(repr(key).encode()))


def natural(name, speed=1.0):
    """How long a sound is when nobody says."""
    return checks.SOUND_EFFECTS[name]["seconds"] / (speed if checks.SOUND_EFFECTS[name]["lasts"] == "gesture" else 1.0)


def lay(piece, seconds, rng):
    """A sound that stays, from pieces of one take. Each piece starts at another place of it, and they cross with the same
    power, so that nobody hears a loop."""
    n, cross = int(round(seconds * RATE)), int(1.5 * RATE)
    out = np.zeros((n, 2))
    at, first = 0, True
    while at < n:
        start = 0 if first else rng.randint(len(piece) // 8, max(len(piece) // 8 + 1, len(piece) // 3))
        part = piece[start:].copy()
        ramp = np.sin(np.linspace(0, np.pi / 2, cross))[:, None]
        if not first:
            part[:cross] *= ramp
        if at + len(part) < n:
            part[-cross:] *= ramp[::-1]
        m = min(len(part), n - at)
        out[at:at + m] += part[:m]
        at += len(part) - cross
        first = False
    return out


def render(name, seconds=None, size=1.0, speed=1.0, pitch=0.0, material=None, seed=0, top=None):
    """One effect: its samples with two sides, and its moment in seconds. It has the loudness of a voice where it is loudest.

    The moment is the time inside the sound that the film puts on its picture: the start of a hit, the end of a riser, and
    the nearest point of a thing that goes by."""
    about = checks.SOUND_EFFECTS[name]
    asked = float(seconds) if seconds is not None and about["lasts"] != "hit" else natural(name, speed)
    material = material or about.get("materials", (None,))[0]
    # A very short one is cut from a short one: half a step and half a swing are not a sound of their own.
    made = max(min(LEAST[about["lasts"]], about["seconds"]), min(asked, LONGEST) if about["lasts"] == "loop" else asked)
    ask = Ask(made, float(size), float(speed), float(pitch), material, chance(name, seed), top)
    x, moment = MAKERS[name](ask)
    if about["lasts"] == "loop" and asked > made:
        x = lay(x if x.ndim == 2 else np.stack([x, x], axis=1), asked, chance(name, seed, "lay"))
    # Nothing under 22 Hz and little over 19 kHz: nobody hears it, and it takes the room of what can be heard.
    x = through(through(x, 22), None, 19000, order=4)
    if asked < made:
        x = edges(x[:max(8, int(round(asked * RATE)))], 0.0, min(0.02, 0.3 * asked))
    measure = (lambda y: loudness(y, 0.4, 0.8)) if about["lasts"] == "loop" else loudness
    for _ in range(2):
        x = x * 10 ** (-measure(x) / 20)
        # A click has a peak far over its loudness, and a film has no room for it. It is bent over, as a tape does.
        x = CEILING * np.tanh(x / CEILING)
    return edges(x * 10 ** (-measure(x) / 20), 0.0, 0.004), float(min(moment, len(x) / RATE))


def clip(name, seconds=None, seed=0, **shape):
    """One effect for another mixer: two sides, with a peak of -6 dB. A value that the sound does not have is an error."""
    about = checks.SOUND_EFFECTS[name]
    for key, (low, high) in checks.SHAPE_KEYS.items():
        if key in shape and not low <= shape[key] <= high:
            raise ValueError(f"--{key} is from {low:g} to {high:g}.")
    if "material" in shape and shape["material"] not in about.get("materials", ()):
        raise ValueError(f"{name} is not made of {shape['material']}." + (f" Give one of: {', '.join(about['materials'])}." if "materials" in about else ""))
    if seconds is not None and (about["lasts"] == "hit" or not 0.05 <= seconds <= 1800):
        raise ValueError(f"{name} has its own length." if about["lasts"] == "hit" else "--seconds is from 0.05 to 1800.")
    x, _ = render(name, seconds, seed=seed, **shape)
    x = x if x.ndim == 2 else np.stack([x, x], axis=1)
    return x * 0.5 / np.abs(x).max()
