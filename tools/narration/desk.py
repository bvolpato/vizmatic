"""The desk of a score: play the notes of each section, balance them, and mix them to one stereo track.

Each section is played by itself, and each part has a channel: a filter, an equalizer, its place and its reverb.
The balance of a section is set by measuring each part, so a chord with many notes is not louder than one with few.
Then the section gets the loudness that its energy asks for, and a small correction to the balance of a record. The reverb is shared, so a section rings on into the
next one. The last steps are a bus compressor, a little tape, and a limiter for the true peak."""
import random
from dataclasses import dataclass

import numpy as np
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, oaconvolve, resample_poly, sosfilt, sosfiltfilt

import instruments
from instruments import RATE, SLOW, band, chance, fade
from studio import _bell as bell, _shelf as shelf

STAYS = {"pad": instruments.pad, "drone": instruments.drone, "strings": instruments.strings, "choir": instruments.choir, "horns": instruments.horns, "lead": instruments.lead, "shimmer": instruments.shimmer, "air": instruments.air}
BEFORE, AFTER = 6.0, 5.5     # Seconds of a section before its start, for what leads into it, and after its end.
QUIET, LOUD = -32.5, -11.0   # The loudness of a section with no energy, and of one with all of it, in LUFS.
PEAK = -1.5                  # The true peak of the score, in decibels.
MOST = -15.5                 # The loudness of the score at most, in LUFS.
KEPT = 1.5                   # Decibels that the bus compressor takes at most from a loud passage.
PRESSED = 0.35               # How much of the pressed kit is under the kit.


@dataclass(frozen=True)
class Channel:
    level: float            # Decibels beside the other parts, when both sound. For a drum, its gain.
    low: float              # What is under this frequency goes.
    hall: float = 0.0       # Sends, as a share.
    room: float = 0.0
    echo: float = 0.0
    width: float = 1.0
    pump: float = 0.0       # How far the kick pushes it down.
    eq: tuple = ()          # (frequency, gain, q)
    air: float = 0.0        # A shelf over 8 kHz, in decibels.
    body: float = 0.0       # More of its sides in the band of a voice, in decibels: the mix cuts the middle there, and not the sides.


CHANNELS = {
    "pad": Channel(-10.5, 105, hall=0.32, width=1.7, pump=0.26, body=4.0, eq=((310, -3.5, 0.9), (2600, -1.5, 0.8))),
    "drone": Channel(-5.5, 34, hall=0.20, width=1.3, pump=0.15, body=6.0, eq=((290, -3.0, 0.9),)),
    "strings": Channel(-6.5, 120, hall=0.42, width=1.6, pump=0.10, body=4.0, eq=((340, -2.5, 1.0), (3100, -1.5, 0.9)), air=1.0),
    "choir": Channel(-12.5, 230, hall=0.6, width=1.7, pump=0.14, body=3.0, eq=((380, -2.0, 1.0),), air=2.0),
    "horns": Channel(-8.0, 110, hall=0.50, width=1.4, pump=0.06, body=3.0, eq=((360, -2.0, 1.0),)),
    "lead": Channel(-3.5, 220, hall=0.40, echo=0.16, width=1.2, eq=((2900, -1.5, 0.9),), air=2.5),
    "keys": Channel(-3.0, 75, hall=0.34, room=0.20, width=1.0, pump=0.08, eq=((330, -3.0, 0.9),), air=1.5),
    "pluck": Channel(-7.0, 210, hall=0.28, echo=0.22, width=1.4, pump=0.14, eq=((420, -1.5, 1.0),), air=2.0),
    "solo": Channel(-3.5, 200, hall=0.46, room=0.10, echo=0.10, width=1.0, eq=((1100, -1.5, 0.9), (3000, -1.5, 0.9)), air=1.5),
    "air": Channel(-15.0, 1800, hall=0.45, width=1.5),
    "shimmer": Channel(-17.0, 500, hall=0.80, echo=0.20, width=1.3, air=2.0),
    "mallet": Channel(-7.0, 160, hall=0.30, room=0.16, echo=0.10, width=1.1, pump=0.06, eq=((420, -1.5, 1.0),), air=1.5),
    "pizz": Channel(-8.5, 120, hall=0.34, room=0.22, width=1.1, pump=0.06, eq=((330, -1.5, 1.0),), air=2.0),
    "seq": Channel(-10.0, 180, hall=0.16, room=0.06, echo=0.26, width=1.15, pump=0.18, eq=((2600, -1.5, 0.9),), air=2.0),
    "ping": Channel(-15.0, 600, hall=0.46, echo=0.34, width=1.3),
    "bells": Channel(-12.0, 350, hall=0.50, echo=0.16, width=1.4, air=1.0),
    "spiccato": Channel(-9.0, 100, hall=0.24, room=0.12, width=1.4, pump=0.10, body=3.0, eq=((330, -2.0, 1.0),), air=1.5),
    "bass": Channel(-6.5, 33, width=0.0, pump=0.34, eq=((250, -2.5, 1.0),)),
    "pulse": Channel(-6.0, 33, room=0.02, width=0.0, pump=0.30, eq=((240, -2.0, 1.0),)),
    "upright": Channel(-4.5, 36, room=0.12, width=0.0, pump=0.12, eq=((250, -2.0, 1.0), (900, 1.0, 1.0))),
    "sub": Channel(-10.0, 30, width=0.0, pump=0.40),
    # Drums have a fixed gain, because their sound has a fixed peak.
    "kick": Channel(6.5, 32, room=0.02),
    "softkick": Channel(4.5, 30, room=0.04),
    "brush": Channel(0.5, 300, hall=0.10, room=0.24, width=1.1),
    "clap": Channel(13.0, 160, hall=0.14, room=0.22, eq=((3200, -1.5, 0.8),)),
    "snap": Channel(5.0, 300, hall=0.16, room=0.30),
    "hats": Channel(6.5, 5200, room=0.06, width=1.1),
    "openhat": Channel(3.0, 5200, room=0.08),
    "shaker": Channel(2.5, 3600, room=0.08),
    "toms": Channel(3.5, 55, hall=0.18, room=0.22),
    "taiko": Channel(6.0, 34, hall=0.24, room=0.26, eq=((260, -2.0, 1.0),)),
    "tick": Channel(0.0, 900, hall=0.22, room=0.12),
    # What leads into a section and what marks it.
    "riser": Channel(6.5, 190, hall=0.22, width=1.2, eq=((3000, -2.5, 0.8),)),
    "reverse": Channel(0.0, 230, hall=0.35, width=1.2),
    "impact": Channel(11.0, 28, hall=0.20, room=0.10),
    "drop": Channel(7.0, 26, width=0.0),
    "down": Channel(-1.0, 250, hall=0.30, width=1.2, eq=((3000, -2.0, 0.8),)),
    "crash": Channel(7.0, 2500, hall=0.25, width=1.1),
}
# The parts whose level is measured. A drum has a fixed sound, so it has a fixed gain. What leads into a section and
# what marks it does not make the section loud, so it does not count.
SUSTAINED = ("pad", "drone", "air", "shimmer", "strings", "choir", "horns", "lead", "solo", "keys", "pluck", "mallet", "pizz", "seq", "ping", "bells", "spiccato", "bass", "pulse", "upright", "sub")
DRUMS = ("kick", "softkick", "clap", "snap", "brush", "hats", "openhat", "shaker", "toms", "taiko", "tick")
MARKS = ("riser", "reverse", "impact", "drop", "down", "crash")
# How a mood moves the balance, in decibels.
BALANCE = {
    "calm": {"keys": 1.0, "pad": 2.0},
    "intimate": {"keys": 2.0, "pad": 0.5, "strings": -2.0},
    "wonder": {"pluck": 2.0, "keys": -3.5, "bells": 1.5, "lead": 1.0},
    "tense": {"strings": -13.5, "spiccato": 1.5, "bass": -2.0, "drone": -3.0, "kick": 2.5, "taiko": 2.0, "tick": 2.0, "air": 0.5},
    "drive": {"pad": -3.0, "strings": -2.5, "pluck": 0.5},
    "triumph": {"pad": -3.0, "pluck": -2.0, "bells": -1.0, "spiccato": -2.0, "lead": 1.5},
    "mystery": {"pad": -2.0, "drone": -2.0, "strings": -7.0, "pizz": 2.0, "bells": 1.5, "solo": 2.5, "air": 2.0},
    "night": {"keys": 0.5, "pad": 2.5, "upright": -2.0},
    "machine": {"pad": -4.0, "pulse": 1.0, "seq": 1.0, "strings": -4.0, "tick": 2.0},
    "chase": {"drone": -5.0, "pulse": 0.5, "spiccato": 2.0, "strings": -3.0},
    "lab": {"mallet": 1.0, "pad": -2.0, "pluck": -2.0},
    "heist": {"upright": 2.0, "keys": -0.5, "hats": -4.0, "horns": -2.0, "pizz": 1.0},
    "launch": {"pad": -2.5, "pulse": -1.0, "strings": -1.0},
    "heart": {"keys": 2.0, "pad": 0.5, "solo": 2.5, "strings": -3.0},
}


# How much nearer a mood is than its energy says, in decibels, for a section with no energy. What is tense stays near also
# when little plays. A section with all the energy is as loud as the others.
NEAR = {"tense": 13.0, "chase": 4.0, "mystery": 4.0, "machine": 2.5, "night": 1.5, "heart": 1.5, "intimate": 1.0}


def decibels(x):
    return 10 * np.log10(np.mean(np.square(x, dtype=np.float64)) + 1e-14)


def weighted(x, rate=RATE):
    """The weighting of a loudness meter (BS.1770): less bass, and more of what an ear hears as loud."""
    k, q, high = np.tan(np.pi * 1681.974450955533 / rate), 0.7071752369554196, 10 ** (3.999843853973347 / 20)
    mid, a0 = high ** 0.4996667741545416, 1 + k / q + k * k
    shelf = [(high + mid * k / q + k * k) / a0, 2 * (k * k - high) / a0, (high - mid * k / q + k * k) / a0, 1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]
    k, q = np.tan(np.pi * 38.13547087602444 / rate), 0.5003270373238773
    a0 = 1 + k / q + k * k
    return sosfilt(np.array([shelf, [1, -2, 1, 1, 2 * (k * k - 1) / a0, (1 - k / q + k * k) / a0]]), x, axis=0)


def loudness(x, rate=RATE):
    """The loudness of a track where it sounds, in LUFS."""
    y = weighted(x, rate)
    hop = rate // 10
    n = len(y) // hop
    if n < 5:
        return decibels(y) + 3.01 - 0.691
    power = np.square(y[: n * hop], dtype=np.float64).reshape(n, hop, 2).mean(axis=1).sum(axis=1)
    blocks = np.convolve(power, np.ones(4) / 4, "valid")
    loud = blocks[blocks > 10 ** ((-70 + 0.691) / 10)]
    if not len(loud):
        return -70.0
    loud = loud[loud > loud.mean() * 0.1]
    return -0.691 + 10 * np.log10(loud.mean())


def sounding(x, rate, plain):
    """The level of one part where it sounds. The floor of a bass is measured as it is: a meter takes it out."""
    y = x if plain else weighted(x, rate)
    hop = rate // 10
    n = len(y) // hop
    if not n:
        return 0.0
    power = np.square(y[: n * hop], dtype=np.float64).reshape(n, -1).mean(axis=1)
    loud = power[power > power.max() * 10 ** -2.4]
    return float(np.sqrt(loud.mean())) if len(loud) else 0.0


def place(out, at, sound, level, rate, pan=0.0):
    a = int(round(at * rate))
    if a < 0:
        sound, a = sound[-a:], 0
    n = min(len(sound), len(out) - a)
    if n > 0:
        # A place in the image turns the two sides, and keeps the width of the sound.
        out[a : a + n] += sound[:n] * np.array((level * min(1.0, 1 - pan * 0.8), level * min(1.0, 1 + pan * 0.8)), dtype=np.float32)


class Player:
    """Plays the notes of the sounds that die away. Two hits in a row are two takes."""

    def __init__(self, kit, seed):
        self.kit, self.seed, self.last = kit, seed, {}

    def sound(self, note, rng):
        last = self.last.get((note.part, note.note))
        take = rng.randrange(instruments.TAKES - 1)
        self.last[note.part, note.note] = take = take + 1 if last is not None and take >= last else take
        # A handful of colors for each sound is enough, and each one is made once.
        kit, force, tenths = self.kit, round(note.force * 4) / 4, max(4, round(note.seconds * 10))
        match note.part:
            case "keys": x = kit.take("keys", note.note, force, variant=take % 2)
            case "pluck": x = kit.take("pluck", note.note, force, 0.6 if note.seconds > 0.25 else 0.42, variant=take % 3)
            case "bells": x = kit.take("bell", note.note, force)
            case "bass": x = kit.take("bass", note.note, max(1, round(note.seconds * 10)), force)
            case "toms": x = kit.take("tom", note.note or 46, force, variant=take)
            case "hats" | "openhat": x = kit.take("hat", note.part == "openhat", force, variant=take)
            case "shaker": x = kit.take("shaker", note.force > 0.5, variant=take)
            case "spiccato": x = kit.take("spiccato", note.note, force, variant=take)
            case "kick" | "softkick" | "clap" | "snap" | "taiko": x = kit.take(note.part, force, variant=take)
            case "brush": x = kit.take("brush", note.force > 0.5, variant=take)
            case "pulse": x = kit.take("pulse", note.note, max(4, round(note.seconds * 100)), force)
            case "seq" | "mallet": x = kit.take(note.part, note.note, force, variant=take % 2)
            case "pizz": x = kit.take("pizz", note.note, force, variant=take)
            case "upright": x = kit.take("upright", note.note, max(2, round(note.seconds * 10)), force)
            case "ping": x = kit.take("ping", note.note)
            case "tick": x = kit.take("tick", variant=take)
            case "impact": x = kit.take("impact", force, variant=take % 2)
            case "crash": x = kit.take("crash", variant=take % 2)
            case "riser" | "reverse": x = kit.take(note.part, tenths, note.notes)
            case "down": x = kit.take("down", tenths)
            case "drop": x = kit.take("drop")
        if note.part == "keys" and note.seconds < len(x) / RATE - 0.2:
            # The damper comes back on the string.
            n = int(note.seconds * RATE)
            x = x[: n + int(0.4 * RATE)].copy()
            x[n:] *= np.exp(-np.arange(len(x) - n) / RATE * 13)[:, None]
            x = fade(x, 0, 0.05)
        return x


def sub(note, seconds, rise, fall):
    """A floor: a sine, and a little of its octave for a small speaker."""
    t = instruments.clock(seconds + fall, SLOW)
    f = instruments.hz(note)
    x = np.sin(2 * np.pi * f * t) + 0.16 * np.sin(4 * np.pi * f * t + 0.5) + 0.05 * np.sin(6 * np.pi * f * t)
    x = fade(x * (0.85 + 0.15 * np.exp(-t * 0.8)), rise, fall, SLOW)
    return np.stack([x, x], axis=1).astype(np.float32)


def stem(part, notes, section, start, samples, player):
    """One part of one section, dry, at its own rate. Returns the samples and their rate."""
    stays = part in STAYS or part in ("sub", "solo")
    rate = SLOW if stays else RATE
    out = np.zeros((samples * rate // RATE + 1, 2), dtype=np.float32)
    rng = random.Random(f"{player.seed}/{section.index}/{part}/takes")
    if part == "solo":
        # One player plays one note at a time. A note ends where the next one starts, and a gap is a breath.
        row = sorted(notes, key=lambda n: n.at)
        phrases = []
        for k, note in enumerate(row):
            following = row[k + 1].at if k + 1 < len(row) else 1e9
            end = min(note.at + note.seconds, following)
            if end - note.at < 0.06:
                continue
            if phrases and note.at - phrases[-1][-1][1] < 0.14:
                phrases[-1][-1] = (phrases[-1][-1][0], note.at, *phrases[-1][-1][2:])
                phrases[-1].append((note.at, end, note.note, note.light[0]))
            else:
                phrases.append([(note.at, end, note.note, note.light[0])])
        for phrase in phrases:
            place(out, phrase[0][0] - start, instruments.solo(phrase, f"{player.seed}/{section.index}/{phrase[0][0]:.4f}"), 1.0, rate)
        return out, rate
    for note in sorted(notes, key=lambda n: (n.at, n.note)):
        if part == "sub":
            x = sub(note.note, note.seconds, note.rise or 0.1, note.fall or 0.3)
        elif stays:
            key = f"{player.seed}/{section.index}/{part}/{note.at:.4f}"
            x = STAYS[part](note.note, note.seconds, key, note.light, note.rise if note.rise is not None else 0.4, note.fall if note.fall is not None else 0.8)
        else:
            x = player.sound(note, rng)
        # What leads to a moment ends on it, whatever its length.
        at = note.at + note.seconds - len(x) / RATE if part in ("riser", "reverse") else note.at
        place(out, at - start, x, note.level, rate, note.pan)
    return out, rate


def channel(x, rate, how, pump):
    """The channel of one part: its filter, its equalizer, its width, and the breath for the kick."""
    for side in range(2):
        # One side at a time: a filter works in double precision, and a long film has many samples.
        x[:, side] = sosfilt(butter(2, how.low, "high", fs=rate, output="sos"), x[:, side])
        for f, gain, q in how.eq:
            x[:, side] = bell(x[:, side], rate, f, gain, q)
        if how.air:
            x[:, side] = shelf(x[:, side], rate, 8000, how.air)
    if how.width != 1.0:
        middle, side = (x[:, 0] + x[:, 1]) / 2, (x[:, 0] - x[:, 1]) / 2 * how.width
        x[:, 0], x[:, 1] = middle + side, middle - side
    if how.body:
        middle, side = (x[:, 0] + x[:, 1]) / 2, bell((x[:, 0] - x[:, 1]) / 2, rate, 720, how.body, 0.5)
        x[:, 0], x[:, 1] = middle + side, middle - side
    if how.pump and pump is not None:
        x *= (1 - how.pump * pump[:: RATE // rate][: len(x)])[:, None]
    return x


def pumping(kicks, start, samples):
    """What the kicks take from the parts that stay, from 0 to 1. It is a breath, and not an effect."""
    if not kicks:
        return None
    out = np.zeros(samples + RATE, dtype=np.float32)
    t = np.arange(int(0.34 * RATE)) / RATE
    shape = (np.clip(t / 0.012, 0, 1) * np.exp(-np.maximum(0, t - 0.03) * 10.5)).astype(np.float32)
    for note in kicks:
        a = int((note.at - start - 0.008) * RATE)
        if a < 0 or a >= len(out):
            continue
        n = min(len(shape), len(out) - a)
        out[a : a + n] = np.maximum(out[a : a + n], shape[:n] * min(1.0, note.level))
    return out


def target(power):
    return QUIET + (LOUD - QUIET) * min(1.0, max(0.0, power)) ** 0.7


# The balance of a record: the level of each third of the spectrum beside 1 kHz, in decibels. There is less at 3 kHz
# than on a record, because a voice is there.
BALANCED = ((40, 4.5), (63, 7.0), (100, 5.5), (160, 4.0), (250, 3.0), (400, 2.5), (630, 1.5), (1000, 0.0), (1600, -4.0), (2500, -8.0), (4000, -10.5), (6300, -10.5), (10000, -10.5), (16000, -15.0))
# What a section with little energy has beside it: less floor, more of the warm middle, and less light.
DARKER = ((40, -5.0), (63, -4.0), (100, -3.0), (160, 0.0), (250, 2.5), (400, 4.0), (630, 2.0), (1000, 0.0), (2500, -1.5), (4000, -2.0), (10000, -2.5), (16000, -4.0))
CENTERS = np.array([center for center, _ in BALANCED], dtype=float)


def thirds(x):
    """The level of each third of the spectrum of a track, in decibels."""
    size = 8192
    window, power = np.hanning(size), np.zeros(size // 2 + 1)
    mono = x.mean(axis=1)
    for at in range(0, max(1, len(mono) - size // 2), size // 2):
        part = mono[at : at + size]
        power += np.abs(np.fft.rfft(part * window[: len(part)], size)) ** 2
    f = np.fft.rfftfreq(size, 1 / RATE)
    return np.array([10 * np.log10(power[(f >= center / 1.26) & (f < center * 1.26)].sum() + 1e-12) for center in CENTERS])


def wanted(power):
    return np.array([level for _, level in BALANCED]) + (1 - power) * np.interp(np.log(CENTERS), np.log([f for f, _ in DARKER]), [level for _, level in DARKER])


def correction(body, power, part=0.7, most=4.0):
    """How a section moves a part of the way to the balance of a record: decibels for each third, a few at most, with a wide curve."""
    off = thirds(body) - wanted(power)
    off -= off[(CENTERS > 80) & (CENTERS < 5000)].mean()
    gain = -part * np.convolve(np.pad(off, 1, mode="edge"), (0.25, 0.5, 0.25), "valid")
    # A section with no bass stays without one: there is nothing down there to make louder.
    return np.clip(gain, -most, np.where(CENTERS < 130, 0.5, most))


def equalizer(gain):
    """A filter that moves no phase, so the starts of the drums stay together."""
    bins = np.fft.rfftfreq(4096, 1 / RATE)
    curve = np.interp(np.log(np.maximum(bins, 20)), np.log(CENTERS), gain)
    return (np.roll(np.fft.irfft(10 ** (curve / 20)), 2048) * np.hanning(4096)).astype(np.float32)


def filtered(x, kernel):
    """Filter a track in its place."""
    for side in range(2):
        x[:, side] = oaconvolve(x[:, side], kernel, mode="full")[2048 : 2048 + len(x)]


def air(body, power):
    """How much of its own top a section needs over 10 kHz, where the sounds that stay have nothing. Returns a gain for `shine`."""
    level = thirds(body)
    short = 10 ** ((level[CENTERS == 1000][0] + wanted(power)[-2] - 3.0) / 10) - 10 ** (level[-1] / 10) - 0.2 * 10 ** (level[-2] / 10)
    if short <= 0:
        return 0.0
    made = thirds(shine(body))[-2:]
    return float(min(1.6, np.sqrt(short / (np.sum(10 ** (made / 10)) + 1e-9))))


def shine(x):
    """The octave over a sound, made from the sound: it follows the music, so it is not a hiss."""
    made = np.empty_like(x)
    for side in range(2):
        source = band(x[:, side], 3600, 8000)
        # A running sum can end a little under zero, so it is held at zero.
        level = np.sqrt(np.maximum(0, uniform_filter1d(source * source, RATE // 50))) + 1e-5
        made[:, side] = band(source * np.abs(source) / level, 7600, 17000)
    return made


BUSES = {"dry": lambda how: 1.0, "hall": lambda how: how.hall, "room": lambda how: how.room, "echo": lambda how: how.echo}


def part_track(part, notes, section, start, samples, player, pump):
    """One part of a section through its channel, at its level beside the other parts, in stereo at the rate of the score."""
    raw, rate = stem(part, notes, section, start, samples, player)
    how = CHANNELS[part]
    x = channel(raw, rate, how, pump)
    gain = 0.1 * 10 ** ((how.level + BALANCE.get(section.mood, {}).get(part, 0.0)) / 20)
    if part in SUSTAINED:
        level = sounding(x, rate, part in ("bass", "sub", "drone"))
        # A part that plays two notes is not pulled up to the level of a part that plays all the time.
        gain *= min(1 / level, 40.0) if level > 1e-6 else 0.0
    if rate != RATE:
        x = resample_poly(x, RATE // rate, 1, axis=0)
    out = np.zeros((samples, 2), dtype=np.float32)
    out[: min(samples, len(x))] = x[:samples]
    out *= np.float32(gain)
    return out


def section_mix(section, notes, player, beat, total):
    """One section: its sound without a space and what it sends to each space, as buses from a time of the film. The parts
    are summed as they are made, and each one is let go: a section can be a film of fifteen minutes."""
    if not notes:
        return None
    start = max(0.0, min(section.start * beat - BEFORE, min(note.at for note in notes) - 0.5))
    stop = max([section.end * beat, *(n.at + min(n.seconds, 4.0) for n in notes)]) + AFTER
    samples = int((min(stop, total + 1.0) - start) * RATE) // 2 * 2
    by_part = {}
    for note in notes:
        by_part.setdefault(note.part, []).append(note)
    pump = pumping(by_part.get("kick"), start, samples)
    buses = {name: np.zeros((samples, 2), dtype=np.float32) for name in BUSES}

    def add(part, x):
        for name, share in BUSES.items():
            if share(CHANNELS[part]):
                buses[name] += x * np.float32(share(CHANNELS[part]))

    kit = np.zeros((samples, 2), dtype=np.float32)
    for part in sorted(set(by_part) - set(MARKS)):
        track = part_track(part, by_part[part], section, start, samples, player, pump)
        add(part, track)
        if part in DRUMS:
            kit += track
        del track
    if kit.any():
        # The kit pressed hard and put back under itself: the skins and the room come up, and the hits stay as they are.
        buses["dry"] += np.float32(PRESSED) * press(kit)
    del kit
    a, b = max(0, int((section.start * beat - start) * RATE)), int((section.end * beat - start) * RATE)
    body, power = buses["dry"][a:b], sum(section.energy) / 2
    if len(body) > RATE // 8 and body.any():
        shown = 0.0
        if len(body) > RATE // 2:
            # The balance comes before the level, because the one changes the other.
            # A dark section is dark because of what it plays, so it is moved less.
            kernel = equalizer(correction(body, power, 0.3 if section.like == "tense" else 0.7))
            for x in buses.values():
                filtered(x, kernel)
            # What is quiet has no light of its own over it: it would be a hiss.
            shown = air(body, power) * float(np.clip((power - 0.35) / 0.25, 0, 1))
        level = loudness(body)
        if shown:
            buses["dry"] += shine(buses["dry"]) * np.float32(shown)
        ramp = np.full(samples, min(target(power) + NEAR.get(section.mood, 0.0) * (1 - power), LOUD) + section.level - level, dtype=np.float32)
        if section.energy[0] != section.energy[1]:
            # A section that grows gets a part of its growth from more parts, and the rest from here.
            ramp += (LOUD - QUIET) * 0.6 * (np.interp((np.arange(samples) / RATE + start) / beat, (section.start, section.end), section.energy) - power).astype(np.float32)
        if section.form.levels or section.form.breaths:
            # Its shape, in steps of a twentieth of a second.
            grid = np.arange(0, samples + RATE // 20, RATE // 20)
            ramp += np.interp(np.arange(samples), grid, [section.form.level((at / RATE + start) / beat, at / RATE + start) for at in grid]).astype(np.float32)
        ramp = (10 ** (ramp / 20))[:, None]
        for x in buses.values():
            x *= ramp
    # What leads into the section and what marks its start goes with the energy of the start, and not with its balance.
    edge = np.float32(10 ** ((target(max(section.energy[0], 0.25)) + 0.5 * section.level + 20) / 20))
    for part in sorted(set(by_part) & set(MARKS)):
        add(part, part_track(part, by_part[part], section, start, samples, player, pump) * edge)
    return start, buses


# ── The spaces ───────────────────────────────────────────────────────────────────────────────────

def space(seed, seconds, low, high, predelay, early):
    """A space: first some single echoes, then a dense tail that is darker as it dies, and different at the two sides."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    rng = chance(seed, "space", seconds)
    out = np.zeros((n, 2))
    edges = (low, 350, 900, 2000, 4200, high)
    # A hall keeps the low middle longest. The top goes first, so a tail is warm and an "s" in it is short.
    for a, b, part in zip(edges, edges[1:], (0.95, 1.0, 0.9, 0.66, 0.44)):
        out += band(rng.normal(size=(n, 2)), a, b) * np.exp(-t * 6.9 / (seconds * 0.8 * part))[:, None]
    out *= np.clip(t / 0.035, 0, 1)[:, None] ** 0.7
    # A tone of the middle comes out as strong as it went in, so a send is a share of the sound.
    power, f = np.abs(np.fft.rfft(out, axis=0)) ** 2, np.fft.rfftfreq(n, 1 / RATE)
    out /= np.sqrt(power[(f > 300) & (f < 3000)].mean())
    for k in range(early):
        at = int((0.009 + 0.068 * (k / early) ** 1.3) * RATE)
        for side in range(2):
            out[min(n - 1, at + int(rng.uniform(0, 0.006) * RATE)), side] += 0.10 * (1 - k / early) * rng.choice((-1, 1))
    out = np.concatenate([np.zeros((int(predelay * RATE), 2)), out])
    return fade(out, 0, 0.2).astype(np.float32)


def echoes(send, seconds):
    """Echoes that go from side to side, each one darker."""
    delay = int(seconds * RATE)
    out = np.zeros_like(send)
    feed = band(send.mean(axis=1), 350, 5200).astype(np.float32)
    for k in range(5):
        feed = np.concatenate([np.zeros(delay, dtype=np.float32), feed[:-delay]]) * np.float32(0.52)
        if k:
            feed = band(feed, None, 5200 - 700 * k, order=1).astype(np.float32)
        out[:, 1 - k % 2] += feed
    return out


def press(x, ratio=7.0):
    """A hard compressor for the drums. It works on the level of 4 ms, and both sides move together."""
    level = np.sqrt(np.maximum(0, uniform_filter1d(np.square(x).mean(axis=1).astype(np.float64), RATE // 250))) + 1e-7
    heard = level[level > level.max() * 0.003]
    over = np.maximum(1.0, level / np.percentile(heard, 55))
    return (x * uniform_filter1d(over ** (1 / ratio - 1), RATE // 20)[:, None]).astype(np.float32)


# ── The bus ──────────────────────────────────────────────────────────────────────────────────────

def glue(x, ratio=1.7, slow=0.22, fast=0.02):
    """A bus compressor that works a little, and only on what is louder than its surroundings. Both sides move together."""
    hop = RATE // 1000
    n = len(x) // hop
    y = sosfilt(butter(1, 90, "high", fs=RATE, output="sos"), x.mean(axis=1))
    level = np.sqrt(np.square(y[: n * hop], dtype=np.float64).reshape(n, hop).mean(axis=1)) + 1e-6
    level = 20 * np.log10(level)
    # The threshold follows the passage, so a quiet section has the same glue as a loud one.
    around = np.maximum(0, uniform_filter1d(10 ** (level / 10), 4000))
    over = np.maximum(0, level - 10 * np.log10(around + 1e-9) - 2.5)
    wanted = np.minimum(KEPT * 1.6, over * (1 - 1 / ratio))
    gain, last = np.empty(n), 0.0
    down, up = np.exp(-1 / (fast * 1000)), np.exp(-1 / (slow * 1000))
    for i, want in enumerate(wanted):
        last = want + (last - want) * (down if want > last else up)
        gain[i] = last
    curve = np.interp(np.arange(len(x)) / hop, np.arange(n) + 0.5, gain)
    return (x * (10 ** (-np.minimum(curve, KEPT) / 20))[:, None]).astype(np.float32)


def true_peaks(x, hop):
    """The peak of each hop between the samples too, at four times the rate."""
    n = len(x) // hop
    out = np.abs(x[: n * hop]).reshape(n, -1).max(axis=1)
    size = 20 * RATE // hop * hop
    for a in range(0, n * hop, size):
        part = x[max(0, a - 64) : min(len(x), a + size + 64)]
        wide = np.abs(resample_poly(part, 4, 1, axis=0)).max(axis=1)[(a - max(0, a - 64)) * 4 :]
        rows = min(size, n * hop - a) // hop
        out[a // hop : a // hop + rows] = np.maximum(out[a // hop : a // hop + rows], wide[: rows * hop * 4].reshape(rows, -1).max(axis=1))
    return out


def limit(x, ceiling):
    """A limiter that looks ahead and lets go slowly. It holds the true peak under the ceiling."""
    hop = RATE // 2000
    for _ in range(2):
        need = np.minimum(1.0, ceiling / (true_peaks(x, hop) + 1e-9))
        if need.min() >= 1.0:
            break
        low = minimum_filter1d(need, 9)
        gain, last = np.empty(len(low)), 1.0
        back = 1 - np.exp(-1 / (0.12 * 2000))
        for i, want in enumerate(low):
            last = want if want < last else last + (want - last) * back
            gain[i] = last
        # The smallest gain near by is in each of the five, so their average is never over what a peak needs.
        gain = uniform_filter1d(gain, 5)
        x = (x * np.interp(np.arange(len(x)) / hop, np.arange(len(gain)) + 0.5, gain)[:, None]).astype(np.float32)
    return x


SHUT, TAIL = 60.0, 30.0   # Decibels that a stop takes from the music, and from its echoes.


def gates(sections, samples):
    """What the stops leave, as a gain for each sample: of the music, which is shut in a twentieth of a second, and of its
    echoes, which die in some tenths. The blow opens both. None for a score with no stop and no blow."""
    rows = sorted(stop for section in sections for stop in section.form.stops)
    hushes = [row for section in sections for row in section.form.hushes]
    if not rows and not hushes:
        return None
    music, echo = np.zeros(samples, dtype=np.float32), np.zeros(samples, dtype=np.float32)
    back = int(0.003 * RATE)
    for a, b in rows:
        i, j = int(a * RATE), min(int(b * RATE), samples)
        t = np.arange(max(0, j - i)) / RATE
        for line, depth, quick in ((music, SHUT, 0.05), (echo, TAIL, 0.30)):
            line[i:j] = np.minimum(line[i:j], -depth * np.clip(t / quick, 0, 1) ** 0.8)
            if j - back > i:
                line[j - back:j] *= np.linspace(1, 0, back)
    # Before a blow all of it steps back, also what leads to the blow, and comes back with it.
    for a, b, until, depth in hushes:
        i, j = max(0, int(a * RATE)), min(int(until * RATE), samples)
        t = np.clip((np.arange(max(0, j - i)) / RATE + i / RATE - a) / (b - a), 0, 1)
        step = -depth * t * t * (3 - 2 * t)
        step[max(0, len(step) - back):] *= np.linspace(1, 0, min(back, len(step)))
        for line in (music, echo):
            line[i:j] = np.minimum(line[i:j], step)
    return 10 ** (music / 20), 10 ** (echo / 20)


def lift(sections, speech, beat, total):
    """Decibels for each hundredth of a second. Where the picture speaks and the voice does not, a strong section comes
    up by some decibels, and it is back before the next word. A pause under 2.5 seconds is too short for this, and
    nothing moves there, unless a blow opens the section: the blow covers the move. A longer one moves in proportion, and
    slowly, so that nobody hears a fader."""
    t = np.arange(int(total * 100) + 400) / 100
    out = np.zeros(len(t))
    ease = lambda u: np.clip(u, 0, 1) ** 2 * (3 - 2 * np.clip(u, 0, 1))
    for section in sections:
        start, end, power = section.start * beat, section.end * beat, max(section.energy)
        if power < 0.55:
            continue
        for a, b in speech.windows:
            last_one = section is sections[-1] and b >= speech.total - 0.1
            first, last = max(a, start), speech.total + 4 if last_one else min(b, end)
            # A blow at the start of the section covers a quick rise. The end of the film needs no way back.
            covered = section.blow > 0.3 and first - start < 0.8
            size = min(last, speech.total) - first
            most = (power - 0.45) / 0.55 * (5.0 * np.clip((size - 0.9) / 1.6, 0, 1) if covered else 4.0 * np.clip((size - 2.5) / 2.0, 0, 1))
            if most <= 0:
                continue
            rise = 0.06 if covered else 1.5
            out = np.maximum(out, most * ease((t - first) / rise) * ease((last - 0.15 - t) / 1.8))
    return out


def centered(x):
    """The floor of a record is in the middle: under 120 hertz there are no sides."""
    floor = sosfiltfilt(butter(2, 120, "low", fs=RATE, output="sos"), (x[:, 0] - x[:, 1]) / 2).astype(np.float32)
    x[:, 0] -= floor
    x[:, 1] += floor
    return x


def mix(sections, notes, speech, beat, total, seed, tonic):
    """The whole score, as stereo samples at 48 kHz."""
    samples = int(round(total * RATE))
    size = samples + 2 * RATE
    buses = {name: np.zeros((size, 2), dtype=np.float32) for name in BUSES}
    player = Player(instruments.Kit(seed, tonic), seed)
    raised = lift(sections, speech, beat, total)
    for section, own in zip(sections, notes):
        result = section_mix(section, own, player, beat, total)
        if result is None:
            continue
        at = int(round(result[0] * RATE))
        n = min(len(result[1]["dry"]), size - at)
        gain = (10 ** (np.interp((at + np.arange(n)) * 100 / RATE, np.arange(len(raised)), raised) / 20)).astype(np.float32)[:, None]
        for name, x in result[1].items():
            x[:n] *= gain
            buses[name][at : at + n] += x[:n]
        del result, x, gain
    # A stop shuts the music, and it lets the echoes of it die.
    gate = gates(sections, size)
    out, tail = buses.pop("dry"), echoes(buses.pop("echo"), 0.75 * beat if beat > 0.4 else 1.5 * beat)
    if gate is not None:
        out *= gate[0][:, None]
    buses["hall"] += tail * np.float32(0.3)
    for name, seconds, predelay in (("hall", 3.0, 0.024), ("room", 0.7, 0.006)):
        send, answer = buses.pop(name), space(seed, seconds, 200, 9500, predelay, 12)
        for side in range(2):
            # Each side hears a little of the other, as in a hall.
            tail[:, side] += oaconvolve(send[:, side] * np.float32(1.02) - send[:, 1 - side] * np.float32(0.02), answer[:, side], mode="full")[:size].astype(np.float32)
        del send
    if gate is not None:
        tail *= gate[1][:, None]
    out += tail
    del tail
    for side in range(2):
        out[:, side] = sosfilt(butter(2, 27, "high", fs=RATE, output="sos"), out[:, side])
    out = glue(centered(out)[:samples])
    # The last chord has gone before the film ends, and the end is silent.
    out = fade(out, 0.01, min(1.4, total * 0.1))
    peak = np.percentile(true_peaks(out, RATE // 1000), 99.9)
    gain = min(10 ** ((PEAK + 4.5) / 20) / max(peak, 1e-9), 10 ** ((MOST - loudness(out)) / 20))
    # A little of the curve of a tape takes the tops first, so the limiter has less to do.
    return limit(np.tanh(out * np.float32(gain * 0.8)) / np.float32(0.8), 10 ** (PEAK / 20))
