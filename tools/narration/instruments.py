"""The instruments of a score. Every sound is made here, from sines, from one cycle of a wave, and from noise.

A sound that stays (a pad, strings, a choir, horns) is a group of players. Each player has a pitch of its own that
drifts, a vibrato of its own and a place of its own, because a group in perfect tune sounds like an organ. A sound
that dies away (keys, a pluck, a bell, a drum) has several takes of each note, so that two hits in a row differ.

A sound depends on its note, its length and its seed only, and never on what was made before it."""
import zlib

import numpy as np
from scipy.signal import butter, sosfilt

from harmony import hz

RATE = 48000
SLOW = 24000  # The rate of the sounds that stay. They have nothing over 10 kHz.
SIZE = 4096   # The samples of one cycle of a wave.
TAKES = 4     # The takes of a sound that dies away.
_TAU = 2 * np.pi


def chance(*key):
    """Numbers by chance that are the same each time for one key. RandomState keeps its numbers in each version of numpy."""
    return np.random.RandomState(zlib.crc32(repr(key).encode()))


def clock(seconds, rate=RATE):
    return np.arange(max(1, int(seconds * rate))) / rate


def hiss(rng, n, same=0.4):
    """Noise at two sides that have a part in common, so that it does not fall apart on one speaker."""
    return np.sqrt(same) * rng.normal(size=(n, 1)) + np.sqrt(1 - same) * rng.normal(size=(n, 2))


def fade(x, rise, fall, rate=RATE):
    """Soft edges, in seconds."""
    for seconds, edge in ((rise, slice(None)), (fall, slice(None, None, -1))):
        n = min(len(x), int(seconds * rate))
        if n:
            x[edge][:n] *= (np.sin(np.linspace(0, np.pi / 2, n)) ** 2).reshape(-1, *([1] * (x.ndim - 1)))
    return x


def band(x, low, high, rate=RATE, order=2):
    top = rate * 0.49
    if low is None:
        return sosfilt(butter(order, min(high, top), "low", fs=rate, output="sos"), x, axis=0)
    if high is None or high >= top:
        return sosfilt(butter(order, low, "high", fs=rate, output="sos"), x, axis=0)
    return sosfilt(butter(order, [low, high], "band", fs=rate, output="sos"), x, axis=0)


def peaks(f, *at):
    """The resonances of a body or of a mouth: (center, width, gain)."""
    return sum(gain / (1 + ((f - center) / width) ** 2) for center, width, gain in at)


def cycle(f, shape, top=10500.0):
    """One cycle of a wave with the harmonics of `shape`, with none over `top`, so that nothing folds back."""
    h = np.arange(1, max(2, min(int(top / f), SIZE // 3)) + 1)
    spectrum = np.zeros(SIZE // 2 + 1, dtype=complex)
    # The phases are by chance but always the same: a wave without sharp peaks is softer than a saw with its edge.
    phase = chance("phase").uniform(0, _TAU, SIZE)[: len(h)]
    spectrum[1 : len(h) + 1] = shape(h, h * f) * np.exp(1j * phase)
    wave = np.fft.irfft(spectrum) * SIZE / 2
    return np.append(wave, wave[0]).astype(np.float32)


def read(wave, phase):
    at = (phase - np.floor(phase)) * SIZE
    i = at.astype(np.int32)
    w = wave[i]
    return w + (wave[i + 1] - w) * (at - i).astype(np.float32)


# ── The sounds that stay ─────────────────────────────────────────────────────────────────────────

def ensemble(note, seconds, key, dark, bright, light, players=6, cents=6.0, vibrato=0.0, late=0.35, width=0.8, rise=0.3, fall=0.8, loose=0.04, breath=None):
    """A group that holds a note. `dark` and `bright` are its spectrum when it plays soft and when it plays strong, and
    `light` is how bright it is at the start and at the end, from 0 to 1. Returns stereo samples at the slow rate."""
    f, rng = hz(note), chance("ensemble", key, note)
    t = clock(seconds + fall, SLOW)
    n = len(t)
    soft, strong = cycle(f, dark), cycle(f, bright)
    out = np.zeros((n, 2), dtype=np.float32)
    glow = np.clip(np.interp(t, (0, max(seconds, 0.1)), light) + 0.07 * np.sin(_TAU * rng.uniform(0.06, 0.11) * t + rng.uniform(0, _TAU)), 0, 1).astype(np.float32)
    total = 0.0
    for k in range(players):
        own = (k / max(1, players - 1) - 0.5) * 2 if players > 1 else 0.0
        # The players in the middle are the loudest and the most in tune. They hold the note when the others beat.
        share = 1.0 - 0.66 * abs(own) ** 0.5
        total += share * share
        # A pitch that is never quite still: the place of the player, a slow drift, and a vibrato that comes late.
        tune = own * abs(own) ** 0.4 * cents * (1 if k % 2 else -1) + rng.uniform(-1.0, 1.0)
        drift = sum(d * np.sin(_TAU * r * t + p) / r for d, r, p in zip(rng.uniform(0.6, 1.8, 2), rng.uniform(0.11, 0.43, 2), rng.uniform(0, _TAU, 2)))
        phase = rng.uniform(0, 1) + f * 2 ** (tune / 1200) * t + f * np.log(2) / 1200 * drift / _TAU
        if vibrato:
            rate = rng.uniform(4.6, 5.7)
            shake = np.clip((t - late - rng.uniform(0, 0.2)) / 0.6, 0, 1) * vibrato * rng.uniform(0.7, 1.2)
            phase += f * np.log(2) / 1200 * shake * np.sin(_TAU * rate * t + rng.uniform(0, _TAU)) / (_TAU * rate)
        w = read(soft, phase)
        w += (read(strong, phase) - w) * glow
        # Nobody starts with the others, or holds a level for long.
        w *= (share * (1 + loose * np.sin(_TAU * rng.uniform(0.2, 0.7) * t + rng.uniform(0, _TAU)))).astype(np.float32)
        skip = int(rng.uniform(0, min(0.05, rise * 0.4)) * SLOW)
        if skip:
            w[skip:] = w[:-skip].copy() if skip < n else 0
            w[:skip] = 0
        pan = (own * width + 1) * np.pi / 4
        out[:, 0] += w * np.float32(np.cos(pan))
        out[:, 1] += w * np.float32(np.sin(pan))
    out /= np.float32(np.sqrt(total))
    if breath:
        low, high, level = breath
        air = band(hiss(rng, n), low, high, SLOW)
        out += (air * level).astype(np.float32)
    return fade(out, rise, fall, SLOW)


def slope(h, f, tilt, cut, steep=2.0):
    return h ** -tilt / np.sqrt(1 + (f / cut) ** (2 * steep))


def pad(note, seconds, key, light=(0.3, 0.3), rise=0.7, fall=1.1):
    """A warm chord tone: seven waves that beat against each other, under a filter that breathes."""
    return ensemble(note, seconds, key, lambda h, f: slope(h, f, 1.1, 520), lambda h, f: slope(h, f, 0.95, 2100, 1.6), light, players=7, cents=9.0, width=0.85, rise=rise, fall=fall, breath=(2600, 10000, 0.004))


def drone(note, seconds, key, light=(0.3, 0.3), rise=1.4, fall=1.6):
    """A low tone that holds a dark place."""
    return ensemble(note, seconds, key, lambda h, f: slope(h, f, 1.2, 300), lambda h, f: slope(h, f, 0.9, 1200, 1.6), light, players=5, cents=7.0, width=0.9, rise=rise, fall=fall, loose=0.16)


def _wood(f):
    """The body of a string instrument."""
    return 0.35 + peaks(f, (280, 70, 0.9), (460, 110, 1.0), (760, 200, 0.6), (1250, 300, 0.55), (2500, 700, 0.35))


def strings(note, seconds, key, light=(0.3, 0.5), rise=0.4, fall=0.7):
    return ensemble(note, seconds, key, lambda h, f: slope(h, f, 1.05, 1100, 1.8) * _wood(f), lambda h, f: slope(h, f, 0.9, 3000, 1.8) * _wood(f), light,
                    players=9, cents=6.5, vibrato=11.0, width=0.75, rise=rise, fall=fall, loose=0.08, breath=(1800, 9000, 0.006))


def lead(note, seconds, key, light=(0.5, 0.6), rise=0.07, fall=0.5):
    """The tune: violins and a soft horn under them."""
    top = ensemble(note, seconds, key, lambda h, f: slope(h, f, 1.0, 1500, 1.6) * _wood(f), lambda h, f: slope(h, f, 0.88, 3200, 1.7) * _wood(f), light,
                   players=7, cents=5.0, vibrato=13.0, late=0.16, width=0.5, rise=rise, fall=fall, loose=0.06, breath=(2000, 8000, 0.004))
    low = horns(note - 12, seconds, (key, "low"), (light[0] * 0.5, light[1] * 0.4), rise=rise + 0.02, fall=fall)
    n = min(len(top), len(low))
    top[:n] += low[:n] * 0.55
    return top


def horns(note, seconds, key, light=(0.5, 0.4), rise=0.09, fall=0.45):
    bell = lambda f: 0.5 + peaks(f, (420, 160, 0.9), (900, 320, 0.5))
    return ensemble(note, seconds, key, lambda h, f: slope(h, f, 1.15, 520, 2.0) * bell(f), lambda h, f: slope(h, f, 0.75, 1500, 1.8) * bell(f), light,
                    players=7, cents=5.5, vibrato=3.5, late=0.5, width=0.55, rise=rise, fall=fall, loose=0.05)


def choir(note, seconds, key, light=(0.3, 0.6), rise=0.6, fall=1.1):
    """Voices that go from "oo" to "ah"."""
    oo = lambda f: 0.03 + peaks(f, (340, 70, 1.0), (820, 90, 0.35), (2400, 160, 0.03))
    ah = lambda f: 0.04 + peaks(f, (720, 110, 1.0), (1150, 130, 0.6), (2700, 220, 0.16), (3500, 350, 0.11), (7000, 1800, 0.05))
    return ensemble(note, seconds, key, lambda h, f: h ** -0.9 * oo(f), lambda h, f: h ** -0.8 * ah(f), light,
                    players=9, cents=10.0, vibrato=17.0, late=0.3, width=0.85, rise=rise, fall=fall, loose=0.12, breath=(900, 8500, 0.014))


# ── The sounds that die away ─────────────────────────────────────────────────────────────────────

class Kit:
    """The sounds that die away, made when a score first asks for them. `tonic` tunes the kick and the drums."""

    def __init__(self, seed, tonic=2):
        self.seed, self.made = seed, {}
        # The lowest note of a kick is the key note or its fifth, where a small speaker still has something.
        self.root = min((hz(note) for octave in (24, 36) for note in (octave + tonic, octave + tonic + 7)), key=lambda f: abs(np.log2(f / 50)))

    def take(self, name, *what, variant=0):
        """One take of a sound: stereo samples with a peak of about 1."""
        key = (name, *what, variant)
        if key not in self.made:
            # A take is the same each time it is made, so a long film can let the old ones go.
            if sum(x.nbytes for x in self.made.values()) > 250_000_000:
                self.made.clear()
            self.made[key] = np.asarray(getattr(self, "_" + name)(chance(self.seed, *key), *what), dtype=np.float32)
        return self.made[key]

    # Keys.

    def _keys(self, rng, note, force):
        """A felt piano: two strings for each note that beat slowly, a soft hammer, and the wood of the case."""
        f, stiff = hz(note), 3.2e-4 * 2 ** ((note - 60) / 14)
        t = clock(min(5.2, 2.2 + 3.0 * 2 ** ((52 - note) / 22)))
        out = np.zeros((len(t), 2))
        cut = (850 + 2300 * force) * (f / 262) ** 0.35
        for k in range(1, 24):
            g = k * f * np.sqrt(1 + stiff * k * k)
            if g > 7500:
                break
            level = abs(np.sin(np.pi * k / 8.3)) / k ** 0.55 * np.exp(-((g / cut) ** 1.15)) * rng.uniform(0.8, 1.2)
            if level < 2e-4:
                continue
            fast, slow = 1.25 * (g / 262) ** 0.62, 0.34 * (g / 262) ** 0.55
            n = min(len(t), int(RATE * 9.5 / max(0.5, slow)))
            s = t[:n]
            swing = 0.72 * np.exp(-fast * s) + 0.28 * np.exp(-slow * s)
            for side in range(2):
                for tune, share in ((-0.22, 0.55), (0.22, 0.45)):
                    out[:n, side] += level * share * rng.uniform(0.85, 1.15) * swing * np.sin(_TAU * g * (1 + (tune + rng.uniform(-0.06, 0.06)) / 1731) * s + rng.uniform(0, _TAU) * (k > 1))
        out /= np.abs(out).max() + 1e-9
        n = int(0.09 * RATE)
        s = clock(0.09)[:n]
        felt = band(hiss(rng, n), 90, 420) * np.exp(-s * 62)[:, None] * 0.2 + band(hiss(rng, n), 1300, 3800) * np.exp(-s * 170)[:, None] * 0.018
        out[:n] += felt * (0.45 + 0.4 * force)
        out[: int(0.004 * RATE)] *= np.linspace(0, 1, int(0.004 * RATE))[:, None]
        # Low strings are at the left of a player, and high ones at the right.
        side = np.clip((note - 62) / 60, -0.35, 0.35)
        return fade(out * np.array([1 - side, 1 + side]), 0, 0.5)

    def _pluck(self, rng, note, force, length):
        """A plucked tone. A soft one is round, and a strong one is bright at its start only."""
        f = hz(note)
        t = clock(length * 2.6)
        out = np.zeros((len(t), 2))
        for k in range(1, 18):
            g = f * k * (1 + 0.00010 * k * k)
            if g > 10500:
                break
            level = k ** (-1.5 + 0.55 * force) * (1.0 if k % 2 else 0.72)
            fall = 2.1 / length + k * (3.4 - 1.5 * force) / length * 0.55
            swing, start = np.exp(-fall * t), rng.uniform(0, 1.2)
            out += (0.72 * level * swing * np.sin(_TAU * g * t + start))[:, None]
            for side, tune in ((0, -5.0), (1, 5.0)):
                out[:, side] += 0.42 * level * swing * np.sin(_TAU * g * 2 ** (tune / 1200) * t + start + rng.uniform(-0.6, 0.6))
        out[: int(0.0025 * RATE)] *= np.linspace(0, 1, int(0.0025 * RATE))[:, None]
        n = int(0.012 * RATE)
        out[:n] += band(hiss(rng, n), 1800, 7000) * np.exp(-np.arange(n) / RATE * 420)[:, None] * 0.10 * force
        return fade(out / (np.abs(out).max() + 1e-9), 0, 0.12)

    def _bell(self, rng, note, force):
        """A celesta: a soft bar, a little glass, and a slow beat between the two sides."""
        f = hz(note)
        t = clock(3.6)
        out = np.zeros((len(t), 2))
        for ratio, level, fall in ((1, 1, 1.25), (2.0, 0.22, 1.9), (3.0, 0.16, 2.6), (4.02, 0.20 * force, 4.5), (6.3, 0.07 * force, 9.0)):
            if f * ratio > 11000:
                continue
            swing = level * np.exp(-fall * (f / 800) ** 0.25 * t)
            out += (0.75 * swing * np.sin(_TAU * f * ratio * t))[:, None]
            for side, tune in ((0, -1.6), (1, 1.6)):
                out[:, side] += 0.3 * swing * np.sin(_TAU * f * ratio * 2 ** (tune / 1200) * t + rng.uniform(0, 0.4))
        out[: int(0.003 * RATE)] *= np.linspace(0, 1, int(0.003 * RATE))[:, None]
        return fade(out / (np.abs(out).max() + 1e-9), 0, 0.5)

    def _spiccato(self, rng, note, force):
        """A short bow of five players."""
        f = hz(note)
        t = clock(0.5)
        out = np.zeros((len(t), 2))
        soft = cycle(f, lambda h, g: slope(h, g, 1.0, 900, 1.6) * _wood(g))
        strong = cycle(f, lambda h, g: slope(h, g, 0.85, 1900 + 1700 * force, 1.5) * _wood(g))
        for k in range(5):
            start = rng.uniform(0, 0.011)
            s = np.maximum(0, t - start)
            phase = rng.uniform(0, 1) + f * 2 ** (rng.normal(0, 5) / 1200) * s + 0.4 * np.exp(-s * 60) * rng.normal(0, 0.3)
            bite = np.exp(-s * 17).astype(np.float32)
            w = read(soft, phase) * (1 - bite) + read(strong, phase) * bite
            level = np.clip(s / 0.010, 0, 1) * np.exp(-s * (8.5 + rng.uniform(-1, 1)))
            pan = ((k - 2) / 2 * 0.6 + 1) * np.pi / 4
            out[:, 0] += w * level * np.cos(pan)
            out[:, 1] += w * level * np.sin(pan)
        bow = band(hiss(rng, len(t)), 1500, 5200) * np.exp(-t * 55)[:, None] * 0.35 * force
        return fade(out / (np.abs(out).max() + 1e-9) + bow * 0.10, 0.001, 0.1)

    def _bass(self, rng, note, tenths, force):
        """A bass: a sine for the floor, and a wave through a filter that closes, so that a phone has the line too."""
        f = hz(note)
        seconds = tenths / 10
        t = clock(seconds + 0.12)
        soft, strong = cycle(f, lambda h, g: slope(h, g, 1.0, 170)), cycle(f, lambda h, g: slope(h, g, 0.8, 700 + 900 * force, 1.6))
        open_ = (np.exp(-t * (9 - 3 * force))).astype(np.float32)
        a, b = read(soft, f * t * 2 ** (3.0 / 1200)), read(strong, f * t)
        # The filter closes after the start of the note: the note speaks, and then it makes room.
        mid = np.tanh((a * 0.55 + b * open_ * (0.5 + 0.8 * force)) * 1.5) * (0.45 + 0.55 * np.exp(-t * 4))
        x = 0.85 * np.sin(_TAU * f * t) * (1 - np.exp(-t * 260)) + (0.22 + 0.3 * force) * mid
        x = fade(x * np.exp(-t * 0.7), 0.005, 0.06)
        return np.stack([x, x], axis=1) / (np.abs(x).max() + 1e-9)

    # Drums.

    def _kick(self, rng, force):
        t = clock(0.55)
        f = self.root
        sweep = f + 2.6 * f * np.exp(-t * 46) + 1.2 * f * np.exp(-t * 14)
        body = np.sin(_TAU * np.cumsum(sweep) / RATE) * np.exp(-t * (10.5 - 2.5 * force))
        knock = band(rng.normal(size=len(t)), 160, 420) * np.exp(-t * 70) * 0.35
        click = band(rng.normal(size=len(t)), 1800, 7500) * np.exp(-t * 300) * 0.34 * force
        x = np.tanh((body * 1.6 + knock) * (1 + 0.5 * force)) * 0.92 + click
        x[: int(0.0012 * RATE)] *= np.linspace(0, 1, int(0.0012 * RATE))
        x = fade(x, 0, 0.08)
        return np.stack([x, x], axis=1) / np.abs(x).max()

    def _clap(self, rng, force):
        """Four people who clap, not at one time, over the body of a snare."""
        t = clock(0.5)
        out = np.zeros((len(t), 2))
        for k in range(5):
            late = np.maximum(0, t - (0, 0.008, 0.017, 0.024, 0.029)[k] - rng.uniform(0, 0.003))
            level = np.where(late > 0, np.exp(-late * (150 if k < 4 else 19)), 0) * (0.75 if k < 4 else 0.55)
            x = band(rng.normal(size=len(t)), rng.uniform(780, 980), rng.uniform(4200, 6200)) * level
            pan = (rng.uniform(-0.7, 0.7) + 1) * np.pi / 4
            out[:, 0] += x * np.cos(pan)
            out[:, 1] += x * np.sin(pan)
        body = (np.sin(_TAU * 187 * t) + 0.5 * np.sin(_TAU * 296 * t)) * np.exp(-t * 30) * 0.7 * force
        out += body[:, None]
        out += band(hiss(rng, len(t)), 2500, 9000) * np.exp(-t * 24)[:, None] * 0.16 * force
        return fade(out / np.abs(out).max(), 0.0004, 0.15)

    def _snap(self, rng, force):
        t = clock(0.22)
        x = sum(level * np.sin(_TAU * f * t + p) * np.exp(-t * fall) for f, level, fall, p in ((1650, 1, 120, 0), (2450, 0.7, 150, 1), (940, 0.35, 90, 2)))
        x = x + band(rng.normal(size=len(t)), 1200, 6500) * (np.exp(-t * 240) + 0.5 * np.where(t > 0.011, np.exp(-(t - 0.011) * 170), 0)) * 0.9
        wide = np.stack([x, np.roll(x, 7)], axis=1)
        return fade(wide / np.abs(wide).max(), 0.0006, 0.08)

    def _hat(self, rng, open_, force):
        """A cymbal: six tones that do not agree, and noise."""
        t = clock(0.42 if open_ else 0.11)
        tones = sum(np.sign(np.sin(_TAU * f * rng.uniform(0.995, 1.005) * t + rng.uniform(0, 6))) for f in (3230, 4370, 5210, 6690, 7940, 9310))
        x = band(tones, 7200, None, order=4) * 0.5
        out = np.stack([x, x], axis=1) + band(hiss(rng, len(t)), 7600, 16500) * 0.8
        out *= np.exp(-t * (11 if open_ else 62 - 14 * force))[:, None]
        out += band(hiss(rng, len(t)), 4500, 9000) * np.exp(-t * 300)[:, None] * 0.25
        return fade(out / np.abs(out).max(), 0.0008, 0.06 if open_ else 0.03)

    def _shaker(self, rng, back):
        t = clock(0.13)
        peak = 0.062 if back else 0.04
        level = np.where(t < peak, (t / peak) ** 2.2, np.exp(-(t - peak) * (48 if back else 66)))
        out = band(hiss(rng, len(t)), 4200 if back else 5200, 11000) * level[:, None]
        return fade(out / np.abs(out).max(), 0.004, 0.03)

    def _tom(self, rng, note, force):
        f = hz(note)
        t = clock(1.0)
        sweep = f * (1 + 0.45 * np.exp(-t * 26))
        x = np.sin(_TAU * np.cumsum(sweep) / RATE) * np.exp(-t * 5.2) + 0.32 * np.sin(_TAU * np.cumsum(sweep * 1.59) / RATE + 1) * np.exp(-t * 9) + 0.14 * np.sin(_TAU * np.cumsum(sweep * 2.3) / RATE) * np.exp(-t * 14)
        skin = band(hiss(rng, len(t)), 300, 3600) * np.exp(-t * 60)[:, None] * 0.22 * force
        out = np.tanh(x * 1.3)[:, None] / np.tanh(1.3) + skin
        out[: int(0.001 * RATE)] *= np.linspace(0, 1, int(0.001 * RATE))[:, None]
        return fade(out / np.abs(out).max(), 0, 0.3)

    def _taiko(self, rng, force):
        """A large drum: the modes of its skin, the stick, and the air that it moves."""
        t = clock(2.2)
        f = self.root * (1.5 if self.root < 45 else 1.0) * rng.uniform(0.99, 1.01)
        sweep = 1 + (0.10 + 0.14 * force) * np.exp(-t * 18)
        out = np.zeros((len(t), 2))
        for ratio, level, fall in ((1, 1, 3.1), (1.594, 0.55, 5.2), (2.136, 0.34, 7.5), (2.296, 0.26, 8.5), (2.653, 0.2, 10.5), (2.918, 0.16, 12), (3.6, 0.1, 16)):
            for side in range(2):
                out[:, side] += level * (1 if ratio == 1 else 0.6 + 0.5 * force) * np.exp(-t * fall) * np.sin(_TAU * np.cumsum(f * ratio * sweep) / RATE + (rng.uniform(0, 1.4) if ratio > 1 else 0))
        out = np.tanh(out * (0.9 + 0.5 * force))
        out += band(hiss(rng, len(t)), 220, 2400) * np.exp(-t * 38)[:, None] * (0.14 + 0.26 * force)
        out += band(hiss(rng, len(t)), 2400, 7000) * np.exp(-t * 150)[:, None] * 0.12 * force
        out[: int(0.0015 * RATE)] *= np.linspace(0, 1, int(0.0015 * RATE))[:, None]
        return fade(out / np.abs(out).max(), 0, 0.6)

    def _tick(self, rng):
        t = clock(0.07)
        x = np.sin(_TAU * 1870 * t) * np.exp(-t * 170) + 0.6 * np.sin(_TAU * 3010 * t) * np.exp(-t * 260) + band(rng.normal(size=len(t)), 2500, 7000) * np.exp(-t * 400) * 0.4
        wide = np.stack([x, np.roll(x, 5)], axis=1)
        return fade(wide / np.abs(wide).max(), 0.0006, 0.02)

    def _crash(self, rng):
        t = clock(3.6)
        out = np.zeros((len(t), 2))
        for low, high, level, fall in ((2600, 5200, 0.30, 2.6), (5200, 9000, 0.7, 1.9), (9000, 15500, 0.8, 1.35)):
            out += band(hiss(rng, len(t)), low, high) * level * np.exp(-t * fall)[:, None]
        tones = sum(np.sin(_TAU * f * t + p) for f, p in zip(rng.uniform(3000, 9500, 26), rng.uniform(0, 6, 26))) * 0.035
        out += (tones * np.exp(-t * 2.2))[:, None]
        out *= (1 - 0.4 * np.exp(-t * 60))[:, None]
        return fade(out / np.abs(out).max(), 0.002, 1.2)

    # What leads into a section, and what marks its start.

    def _riser(self, rng, tenths, notes):
        """Air and tones that rise to a moment and stop there."""
        seconds = tenths / 10
        t = clock(seconds)
        u = t / seconds
        out = np.zeros((len(t), 2))
        for k in range(11):
            c = 240 * 1.46 ** k
            out += band(hiss(rng, len(t)), c * 0.74, c * 1.36) * np.exp(-(((u - (k + 0.8) / 11.5) / 0.17) ** 2))[:, None] * (1.15 if k < 8 else 0.8)
        # The tremolo gets faster, so the ear counts down.
        beat = 0.5 + 0.5 * np.sin(_TAU * np.cumsum(2 + 14 * u ** 2) / RATE)
        out *= (u ** 1.7 * (1 - 0.38 * u * beat))[:, None] * 0.8
        for k, note in enumerate(notes):
            for side, tune in ((0, -9), (1, 9)):
                f = hz(note) * 2 ** (tune / 1200) * 2 ** (u ** 2)
                phase = np.cumsum(f) / RATE
                out[:, side] += sum(np.sin(_TAU * h * phase + k) / h ** 1.4 for h in (1, 2, 3, 4)) * u ** 2.6 * 0.16
        return fade(out / np.abs(out).max(), 0.05, 0.012)

    def _reverse(self, rng, tenths, notes):
        """A chord that comes backward, from nothing to its start."""
        seconds = tenths / 10
        t = clock(seconds)
        out = np.zeros((len(t), 2))
        for note in notes:
            for k in range(1, 8):
                g = hz(note) * k
                if g > 7000:
                    break
                swing, start = k ** -1.3 * np.exp(-t * (1.6 + 0.7 * k) * 1.3 / seconds), rng.uniform(0, 6)
                out += (0.75 * swing * np.sin(_TAU * g * t + start))[:, None]
                for side, tune in ((0, -5), (1, 5)):
                    out[:, side] += 0.35 * swing * np.sin(_TAU * g * 2 ** (tune / 1200) * t + start + rng.uniform(-0.5, 0.5))
        out /= np.abs(out).max() + 1e-9
        out += band(hiss(rng, len(t)), 3200, 11000) * np.exp(-t * 4.2 / seconds)[:, None] * 0.09
        return fade(out[::-1] / np.abs(out).max(), 0.1, 0.02)

    def _impact(self, rng, force):
        """A blow: a floor that drops, a drum, a burst, and the metal that stays."""
        t = clock(4.0)
        low = np.tanh(1.5 * np.sin(_TAU * np.cumsum(self.root * 0.72 + self.root * 1.1 * np.exp(-t * 4.5)) / RATE)) * np.exp(-t * 1.55)
        burst = band(hiss(rng, len(t)), 110, 1500) * np.exp(-t * 8)[:, None] * 0.85 + band(hiss(rng, len(t)), 1500, 6500) * np.exp(-t * 17)[:, None] * 0.3 * force
        dust = band(hiss(rng, len(t)), 300, 2200) * np.exp(-t * 2.4)[:, None] * 0.10
        out = low[:, None] * 0.9 + burst * 0.8 + dust
        out[: int(0.001 * RATE)] *= np.linspace(0, 1, int(0.001 * RATE))[:, None]
        return fade(np.tanh(out * 1.15) / np.abs(np.tanh(out * 1.15)).max(), 0, 1.0)

    def _drop(self, rng):
        """A sine that falls two octaves under everything."""
        t = clock(2.4)
        f = self.root * 0.6 + self.root * 1.9 * np.exp(-t * 1.7)
        x = np.tanh(1.3 * np.sin(_TAU * np.cumsum(f) / RATE)) * np.exp(-t * 0.9)
        x = fade(x, 0.004, 0.9)
        return np.stack([x, x], axis=1) / np.abs(x).max()

    def _down(self, rng, tenths):
        """Air that falls away after a blow."""
        seconds = tenths / 10
        t = clock(seconds)
        u = t / seconds
        out = np.zeros((len(t), 2))
        for k in range(9):
            c = 7200 * 0.66 ** k
            out += band(hiss(rng, len(t)), c * 0.7, c * 1.4) * np.exp(-(((u - (k + 0.2) / 9.5) / 0.15) ** 2))[:, None] * (0.6 + 0.06 * k)
        out *= (np.exp(-u * 2.2))[:, None]
        return fade(out / np.abs(out).max(), 0.03, seconds * 0.4)

