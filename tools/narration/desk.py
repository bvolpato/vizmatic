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

STAYS = {"pad": instruments.pad, "drone": instruments.drone, "strings": instruments.strings, "choir": instruments.choir, "horns": instruments.horns, "lead": instruments.lead}
BEFORE, AFTER = 6.0, 5.5     # Seconds of a section before its start, for what leads into it, and after its end.
QUIET, LOUD = -31.0, -12.5   # The loudness of a section with no energy, and of one with all of it, in LUFS.
PEAK = -1.5                  # The true peak of the score, in decibels.
MOST = -15.5                 # The loudness of the score at most, in LUFS.
KEPT = 1.5                   # Decibels that the bus compressor takes at most from a loud passage.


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


CHANNELS = {
    "pad": Channel(-6.5, 105, hall=0.32, width=1.35, pump=0.26, eq=((310, -3.5, 0.9), (2600, -1.5, 0.8))),
    "drone": Channel(-5.5, 34, hall=0.20, width=0.9, pump=0.15, eq=((290, -3.0, 0.9),)),
    "strings": Channel(-5.0, 120, hall=0.42, width=1.25, pump=0.10, eq=((340, -2.5, 1.0), (3100, -1.5, 0.9)), air=1.0),
    "choir": Channel(-11.0, 230, hall=0.6, width=1.4, pump=0.14, eq=((380, -2.0, 1.0),), air=2.0),
    "horns": Channel(-7.0, 110, hall=0.50, width=1.15, pump=0.06, eq=((360, -2.0, 1.0),)),
    "lead": Channel(-4.5, 220, hall=0.40, echo=0.16, width=1.0, eq=((2900, -1.5, 0.9),), air=2.5),
    "keys": Channel(-5.0, 75, hall=0.34, room=0.20, width=1.0, pump=0.08, eq=((330, -3.0, 0.9),), air=1.5),
    "pluck": Channel(-8.5, 210, hall=0.28, echo=0.22, width=1.1, pump=0.14, eq=((420, -1.5, 1.0),), air=2.0),
    "bells": Channel(-13.0, 350, hall=0.50, echo=0.16, width=1.2, air=1.0),
    "spiccato": Channel(-9.0, 100, hall=0.24, room=0.12, width=1.1, pump=0.10, eq=((330, -2.0, 1.0),), air=1.5),
    "bass": Channel(-6.5, 33, width=0.0, pump=0.34, eq=((250, -2.5, 1.0),)),
    "sub": Channel(-10.0, 30, width=0.0, pump=0.40),
    # Drums have a fixed gain, because their sound has a fixed peak.
    "kick": Channel(6.5, 32, room=0.02),
    "clap": Channel(13.0, 160, hall=0.14, room=0.22, eq=((3200, -1.5, 0.8),)),
    "snap": Channel(5.0, 300, hall=0.16, room=0.30),
    "hats": Channel(6.5, 5200, room=0.06, width=1.1),
    "openhat": Channel(3.0, 5200, room=0.08),
    "shaker": Channel(2.5, 3600, room=0.08),
    "toms": Channel(3.5, 55, hall=0.18, room=0.22),
    "taiko": Channel(6.0, 34, hall=0.24, room=0.26, eq=((260, -2.0, 1.0),)),
    "tick": Channel(0.0, 900, hall=0.22, room=0.12),
    # What leads into a section and what marks it.
    "riser": Channel(9.0, 190, hall=0.22, width=1.2, eq=((3000, -2.5, 0.8),)),
    "reverse": Channel(0.0, 230, hall=0.35, width=1.2),
    "impact": Channel(11.0, 28, hall=0.20, room=0.10),
    "drop": Channel(7.0, 26, width=0.0),
    "down": Channel(-1.0, 250, hall=0.30, width=1.2, eq=((3000, -2.0, 0.8),)),
    "crash": Channel(7.0, 2500, hall=0.25, width=1.1),
}
# The parts whose level is measured. A drum has a fixed sound, so it has a fixed gain. What leads into a section and
# what marks it does not make the section loud, so it does not count.
SUSTAINED = ("pad", "drone", "strings", "choir", "horns", "lead", "keys", "pluck", "bells", "spiccato", "bass", "sub")
MARKS = ("riser", "reverse", "impact", "drop", "down", "crash")
# How a mood moves the balance, in decibels.
BALANCE = {
    "calm": {"keys": 1.0, "pad": -0.5},
    "intimate": {"keys": 2.5, "pad": -4.0, "strings": -2.0},
    "wonder": {"pluck": 0.5, "keys": -4.5, "bells": 1.0},
    "tense": {"strings": -10.5, "spiccato": 1.5, "bass": -2.0},
    "drive": {"pad": -3.0, "strings": -2.5, "pluck": 0.5},
    "triumph": {"pad": -3.0, "pluck": -2.0, "bells": -1.0, "spiccato": -2.0},
}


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
            case "kick" | "clap" | "snap" | "taiko": x = kit.take(note.part, force, variant=take)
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
    stays = part in STAYS or part == "sub"
    rate = SLOW if stays else RATE
    out = np.zeros((samples * rate // RATE + 1, 2), dtype=np.float32)
    rng = random.Random(f"{player.seed}/{section.index}/{part}/takes")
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
    x = sosfilt(butter(2, how.low, "high", fs=rate, output="sos"), x, axis=0)
    for f, gain, q in how.eq:
        x = np.stack([bell(x[:, side], rate, f, gain, q) for side in range(2)], axis=1)
    if how.air:
        x = np.stack([shelf(x[:, side], rate, 8000, how.air) for side in range(2)], axis=1)
    if how.width != 1.0:
        middle, side = (x[:, 0] + x[:, 1]) / 2, (x[:, 0] - x[:, 1]) / 2 * how.width
        x = np.stack([middle + side, middle - side], axis=1)
    if how.pump and pump is not None:
        x = x * (1 - how.pump * pump[:: RATE // rate][: len(x)])[:, None]
    return x.astype(np.float32)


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
    return QUIET + (LOUD - QUIET) * min(1.0, max(0.0, power)) ** 0.9


# The balance of a record: the level of each third of the spectrum beside 1 kHz, in decibels. There is less at 3 kHz
# than on a record, because a voice is there. A section with little energy is darker than one with all of it.
BALANCED = ((40, 3.0), (63, 6.5), (100, 6.5), (160, 5.0), (250, 2.5), (400, 1.5), (630, 1.0), (1000, 0.0), (1600, -2.5), (2500, -6.0), (4000, -9.5), (6300, -11.5), (10000, -13.5), (16000, -20.0))
DARKER = ((1000, 0.0), (2500, -1.5), (4000, -3.0), (10000, -6.0), (16000, -8.0))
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
    return np.stack([oaconvolve(x[:, side], kernel, mode="full")[2048 : 2048 + len(x)] for side in range(2)], axis=1).astype(np.float32)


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
    source, made = band(x, 3600, 8000), np.empty_like(x)
    for side in range(2):
        # A running sum can end a little under zero, so it is held at zero.
        level = np.sqrt(np.maximum(0, uniform_filter1d(np.square(source[:, side], dtype=np.float64), RATE // 50))) + 1e-5
        made[:, side] = band(source[:, side] * np.abs(source[:, side]) / level, 7600, 17000)
    return made


def section_stems(section, notes, player, beat, total):
    """The parts of a section, balanced against each other, and the sounds that mark it. Each one is stereo, at the rate
    of the score. The parts together have the loudness that the energy asks for."""
    start = max(0.0, section.start * beat - BEFORE)
    stop = max([section.end * beat, *(n.at + min(n.seconds, 4.0) for n in notes)]) + AFTER
    samples = int((min(stop, total + 1.0) - start) * RATE) // 2 * 2
    by_part = {}
    for note in notes:
        by_part.setdefault(note.part, []).append(note)
    pump = pumping(by_part.get("kick"), start, samples)
    parts, marks = {}, {}
    for part, own in sorted(by_part.items()):
        raw, rate = stem(part, own, section, start, samples, player)
        how = CHANNELS[part]
        x = channel(raw, rate, how, pump)
        gain = 0.1 * 10 ** ((how.level + BALANCE.get(section.mood, {}).get(part, 0.0)) / 20)
        if part in SUSTAINED:
            level = sounding(x, rate, part in ("bass", "sub", "drone"))
            # A part that plays two notes is not pulled up to the level of a part that plays all the time.
            gain *= min(1 / level, 40.0) if level > 1e-6 else 0.0
        x = resample_poly(x, RATE // rate, 1, axis=0) if rate != RATE else x
        x = np.pad(x[:samples], ((0, max(0, samples - len(x))), (0, 0))).astype(np.float32) * np.float32(gain)
        (marks if part in MARKS else parts)[part] = x
    a, b = int((section.start * beat - start) * RATE), int((section.end * beat - start) * RATE)
    body = sum((x[a:b] for x in parts.values()), np.zeros((max(0, b - a), 2), dtype=np.float32))
    middle = sum(section.energy) / 2
    if parts and len(body) > RATE // 8:
        ramp = np.full(samples, target(middle) + section.level - loudness(body), dtype=np.float32)
        if section.energy[0] != section.energy[1]:
            # A section that grows gets a part of its growth from more parts, and the rest from here.
            ramp += (LOUD - QUIET) * 0.55 * (np.interp((np.arange(samples) / RATE + start) / beat, (section.start, section.end), section.energy) - middle).astype(np.float32)
        for x in parts.values():
            x *= (10 ** (ramp / 20))[:, None]
    # What marks the start of a section goes with the energy of the start.
    edge = 10 ** ((target(max(section.energy[0], 0.25)) + 0.5 * section.level + 20) / 20)
    for x in marks.values():
        x *= np.float32(edge)
    return start, (a, b), parts, marks


def section_mix(section, notes, player, beat, total):
    """One section: its sound without a space, what it sends to each space, and where it starts."""
    start, (a, b), parts, marks = section_stems(section, notes, player, beat, total)
    everything = {**parts, **marks}
    if not everything:
        return None
    buses = {name: sum((x * np.float32(share(part)) for part, x in everything.items() if share(part)), np.zeros_like(next(iter(everything.values()))))
             for name, share in (("dry", lambda part: 1.0), ("hall", lambda part: CHANNELS[part].hall), ("room", lambda part: CHANNELS[part].room), ("echo", lambda part: CHANNELS[part].echo))}
    if parts and b - a > RATE // 2:
        body, power = sum(x[a:b] for x in parts.values()), sum(section.energy) / 2
        gain = correction(body, power)
        kernel = equalizer(gain)
        done = filtered(body, kernel)
        level = np.float32(10 ** ((loudness(body) - loudness(done)) / 20))
        buses = {name: filtered(x, kernel) * level for name, x in buses.items()}
        shown = air(done * level, power)
        if shown:
            buses["dry"] += (shine(buses["dry"]) * shown).astype(np.float32)
    else:
        gain = np.zeros(len(CENTERS))
    return start, buses, {"balance": gain.round(1), "levels": {part: round(float(loudness(x[a:b])), 1) for part, x in parts.items()}}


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


def lift(sections, speech, beat, total):
    """Decibels for each hundredth of a second. Where the picture speaks and the voice does not, a strong section comes
    up by some decibels, and it is back before the next word. A pause under 2.5 seconds is too short for this, and
    nothing moves there. A longer one moves in proportion, and slowly, so that nobody hears a fader."""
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
            most = 3.0 * (power - 0.45) / 0.55 * np.clip((min(last, speech.total) - first - 2.5) / 2.0, 0, 1)
            if most <= 0:
                continue
            # A blow at the start of the section covers a quick rise. The end of the film needs no way back.
            rise = 0.3 if section.blow and first - start < 0.8 else 1.5
            out = np.maximum(out, most * ease((t - first) / rise) * ease((last - 0.15 - t) / 1.8))
    return out


def mix(sections, notes, speech, beat, total, seed, tonic):
    """The whole score, as stereo samples at 48 kHz, and what the desk did to each section."""
    samples = int(round(total * RATE))
    size = samples + 2 * RATE
    buses = {name: np.zeros((size, 2), dtype=np.float32) for name in ("dry", "hall", "room", "echo")}
    player = Player(instruments.Kit(seed, tonic), seed)
    raised, done = lift(sections, speech, beat, total), []
    for section, own in zip(sections, notes):
        result = section_mix(section, own, player, beat, total)
        done.append(result[2] if result else None)
        if result is None:
            continue
        at = int(round(result[0] * RATE))
        n = min(len(result[1]["dry"]), size - at)
        gain = (10 ** (np.interp((at + np.arange(n)) * 100 / RATE, np.arange(len(raised)), raised) / 20)).astype(np.float32)[:, None]
        for name, x in result[1].items():
            buses[name][at : at + n] += x[:n] * gain
    out, wet = buses.pop("dry"), echoes(buses.pop("echo"), 0.75 * beat if beat > 0.4 else 1.5 * beat)
    out += wet
    buses["hall"] += wet * np.float32(0.3)
    del wet
    for name, seconds, predelay in (("hall", 3.0, 0.024), ("room", 0.7, 0.006)):
        send, answer = buses.pop(name), space(seed, seconds, 200, 9500, predelay, 12)
        for side in range(2):
            # Each side hears a little of the other, as in a hall.
            out[:, side] += oaconvolve(send[:, side] * 0.82 + send[:, 1 - side] * 0.18, answer[:, side], mode="full")[:size].astype(np.float32)
    for side in range(2):
        out[:, side] = sosfilt(butter(2, 27, "high", fs=RATE, output="sos"), out[:, side])
    # The floor is in the middle, as on a record: under 120 hertz there are no sides.
    floor = sosfiltfilt(butter(2, 120, "low", fs=RATE, output="sos"), (out[:, 0] - out[:, 1]) / 2).astype(np.float32)
    out[:, 0] -= floor
    out[:, 1] += floor
    out = glue(out[:samples])
    # The last chord has gone before the film ends, and the end is silent.
    out = fade(out, 0.01, min(1.4, total * 0.1))
    peak = np.percentile(true_peaks(out, RATE // 1000), 99.9)
    gain = min(10 ** ((PEAK + 2.0) / 20) / max(peak, 1e-9), 10 ** ((MOST - loudness(out)) / 20))
    # A little of the curve of a tape takes the tops first, so the limiter has less to do.
    return limit(np.tanh(out * np.float32(gain * 0.8)) / np.float32(0.8), 10 ** (PEAK / 20)), done
