"""What the sounds of foley.py are made of: modes that ring, noise with a spectrum that moves, many small events, and the
place of a sound in a room.

Nothing here reads a sample or a clock. Each sound gets its chances from its own generator, so it is the same each time."""
import functools

import numpy as np
from scipy.signal import butter, oaconvolve, sosfilt

RATE = 48000
TOP = 20000.0   # Nothing is made over this frequency, so nothing folds back.
TAU = 2 * np.pi


def clock(seconds):
    return np.arange(max(1, int(round(seconds * RATE)))) / RATE


def dies(t, t60):
    """A level that falls by 60 dB in `t60` seconds."""
    return np.exp(-6.9078 * t / t60)


def ease(u):
    u = np.clip(u, 0.0, 1.0)
    return u * u * (3 - 2 * u)


def swell(t, at, rise, fall, power=1.7):
    """A level that comes and goes around a time."""
    return np.exp(-(np.abs(t - at) / np.where(t < at, rise, fall)) ** power)


def octaves(f, center, width):
    """A hill of a spectrum around a frequency, with its width in octaves."""
    return np.exp(-0.5 * (np.log2(np.maximum(f, 1.0) / center) / width) ** 2)


def edges(x, rise=0.0005, fall=0.01):
    """Soft ends, in seconds, so that a sound starts and stops with no click."""
    for seconds, end in ((rise, slice(None)), (fall, slice(None, None, -1))):
        n = min(len(x), max(2, int(seconds * RATE)))
        x[end][:n] *= (np.sin(np.linspace(0, np.pi / 2, n)) ** 2).reshape(-1, *([1] * (x.ndim - 1)))
    return x


def through(x, low=None, high=None, order=2):
    """A filter: what is under `low` and over `high` goes."""
    high = None if high is None or high >= RATE * 0.49 else high
    if low is None and high is None:
        return x
    kind, at = ("band", (low, high)) if low is not None and high is not None else ("low", high) if low is None else ("high", low)
    return sosfilt(butter(order, at, kind, fs=RATE, output="sos"), x, axis=0)


def through_at(x, low, high, rate):
    """The filter of `through`, for a sound that is made at another rate."""
    return sosfilt(butter(2, (low, min(high, 0.48 * rate)), "band", fs=rate, output="sos"), x, axis=0)


def peak(x, at, width, gain=1.0):
    """One resonance: what a body adds around a frequency. `width` is a share of the frequency."""
    r = np.exp(-np.pi * at * width / RATE)
    w = TAU * at / RATE
    return gain * sosfilt(np.array([[1 - r, 0, -(1 - r), 1, -2 * r * np.cos(w), r * r]]), x, axis=0)


# ── Things that ring ─────────────────────────────────────────────────────────────────────────────

# What a thing is made of: the part of its energy that each cycle of a mode loses, the longest time that a thing which
# stands on something can ring, and how long a hard thing touches it. The loss sets the decay of each mode: a mode of
# frequency f falls by 60 dB in 2.2 / (f * loss) seconds. Values of the loss factor of materials: steel 0.0005 to 0.002,
# glass 0.001 to 0.004, stone 0.005 to 0.02, wood 0.01 to 0.04, plastic 0.02 to 0.1, felt and cloth over 0.1.
MATERIALS = {
    "metal": (0.0011, 1.9, 0.00012), "glass": (0.0024, 1.3, 0.00010), "stone": (0.011, 0.22, 0.00016), "wood": (0.020, 0.26, 0.00045),
    "plastic": (0.045, 0.12, 0.00035), "paper": (0.12, 0.06, 0.0008), "felt": (0.22, 0.09, 0.0040), "snow": (0.30, 0.06, 0.0060),
}
BAR = (1.0, 2.756, 5.404, 8.933, 13.34)                     # A bar that is free at its two ends.
COIN = (1.0, 1.73, 2.33, 3.91, 4.11, 6.30, 6.71, 9.2)       # A round plate that is free at its edge.
CUP = (1.0, 2.32, 4.25, 6.63, 9.38, 12.22)                  # The rim of a glass.
BELL = (0.5, 1.0, 1.183, 1.506, 2.0, 2.514, 2.662, 3.011, 4.166, 5.433)
SKIN = (1.0, 1.594, 2.136, 2.296, 2.653, 2.918, 3.156, 3.501, 3.6)


def panel(count, side=0.62):
    """The modes of a plate that is held at its edges: a door, a board, a table."""
    rows = sorted(m * m + n * n * side for m in range(1, 9) for n in range(1, 9))
    return tuple(row / rows[0] for row in rows[:count])


def falls(f, material):
    loss, longest, _ = MATERIALS[material]
    return 1.0 / (f * loss / 2.2 + 1.0 / longest)


def ring(seconds, f, level, t60):
    """Modes that start together and die away, each at its own rate. A mode over the top is left out."""
    t = clock(seconds)
    out = np.zeros(len(t))
    for g, a, fall in zip(np.atleast_1d(f), np.atleast_1d(level), np.atleast_1d(t60)):
        if not 15 < g < TOP or abs(a) < 1e-5:
            continue
        n = min(len(t), int(fall * 1.5 * RATE) + 64)
        s = t[:n]
        out[:n] += edges(a * dies(s, fall) * np.sin(TAU * g * s), 0.0, 0.02 * fall + 0.001)
    return out


def struck(rng, f, ratios, material, seconds=None, force=1.0, tilt=0.35, loose=0.012, contact=None, longest=None):
    """A thing that is hit: its modes, with a little of chance in each, and the contact. A soft or a slow contact is
    long, and it leaves the high modes alone. `longest` is for a thing that hangs free, or that a hand holds."""
    ratios = np.asarray(ratios)
    g = f * ratios * np.exp(rng.normal(0, loose, len(ratios)))
    loss, most, touch = MATERIALS[material]
    t60 = 1.0 / (g * loss / 2.2 + 1.0 / (longest or most))
    contact = (contact or touch) / force
    # A push that lasts `contact` seconds, as a half of a sine, has this spectrum.
    level = ratios ** -tilt * rng.uniform(0.45, 1.0, len(ratios)) / (1 + (g * contact * 1.7) ** 2)
    seconds = seconds or min(6.0, float(t60.max()) * 1.2 + 0.02)
    return edges(ring(seconds, g, level, t60), max(contact * 0.7, 0.00008), 0.25 * seconds)


def tick(rng, low, high, t60, seconds=None):
    """A very short burst of noise: the contact itself."""
    n = max(8, int((seconds or t60) * RATE))
    x = through(rng.normal(size=n + 64), low, high)[64:]
    return edges(x * dies(np.arange(n) / RATE, t60), 0.0001, 0.2 * n / RATE)


def thump(seconds, f, drop=1.6, t60=0.3, quick=40.0):
    """A floor or a body that gives way: a low tone that falls a little and stops."""
    t = clock(seconds)
    return edges(np.sin(TAU * np.cumsum(f * (1 + drop * np.exp(-t * quick))) / RATE) * dies(t, t60), 0.0012, 0.02)


def bubble(rng, radius, rise=0.1, seconds=None):
    """A bubble of air in water (Minnaert): its pitch is 3.26 m/s over its radius, it loses its energy to the water at a
    known rate, and the pitch rises as it comes up."""
    f, loss = 3.26 / radius, 0.13 / radius + 0.0072 * radius ** -1.5
    t = clock(seconds or min(0.5, 7.5 / loss))
    phase = TAU * f * (t + 0.5 * rise * loss * t * t)
    return edges(np.sin(phase) * np.exp(-loss * t) * np.clip(t * f * 1.5, 0, 1), 0.0002, 0.004) * np.where(f * (1 + rise * loss * t) < TOP, 1, 0)


# ── Noise ────────────────────────────────────────────────────────────────────────────────────────

def paint(rng, seconds, shape, sides=1, size=1024, same=0.35):
    """Noise whose spectrum moves. `shape(t, f)` is its level beside pink noise at a time and a frequency. With two sides,
    they have the part `same` in common, so that the noise is wide and does not fall apart on one speaker."""
    hop = size // 4
    n = int(round(seconds * RATE))
    frames = n // hop + 5
    t, f = (((np.arange(frames) - 2) * hop + size / 2) / RATE)[:, None], np.fft.rfftfreq(size, 1 / RATE)[None, :]
    # Pink noise has the same power in each octave. Under 20 Hz there is nothing.
    level = np.clip(shape(np.clip(t, 0, seconds), np.maximum(f, 20.0)), 0, None) * np.sqrt(1000.0 / np.maximum(f, 40.0)) * (f > 18) * (f < TOP)
    level = np.broadcast_to(level, (frames, f.shape[1]))
    draw = lambda: rng.normal(size=level.shape) + 1j * rng.normal(size=level.shape)
    common = draw() if sides == 2 and same > 0 else None
    window = np.hanning(size + 1)[:-1]
    out = np.zeros((frames * hop + size, sides))
    for side in range(sides):
        spectrum = draw() if common is None else np.sqrt(same) * common + np.sqrt(1 - same) * draw()
        rows = np.fft.irfft(spectrum * level, size, axis=1) * window
        for k in range(4):
            # Each fourth frame does not touch the one before it, so they are laid down in one move.
            part = rows[k::4].reshape(-1)
            out[k * hop:k * hop + len(part), side] += part
    out = edges(out[2 * hop:2 * hop + n] * np.sqrt(size / 3.0), 0.0005, 0.002)
    return out if sides == 2 else out[:, 0]


def slow(rng, seconds, rate, low=0.0, high=1.0):
    """A line that wanders between two levels, about `rate` times in a second."""
    count = max(4, int(seconds * rate) + 4)
    points = rng.uniform(0, 1, count)
    at = np.arange(max(1, int(round(seconds * RATE)))) / RATE * rate
    k = np.minimum(at.astype(int), count - 2)
    return low + (high - low) * (points[k] + (points[k + 1] - points[k]) * ease(at - k))


def wander(rng, t, rate, low=0.0, high=1.0):
    """The same line at the times of a spectrum."""
    last = float(np.max(t)) if np.size(t) else 0.0
    count = max(4, int(last * rate) + 4)
    points = rng.uniform(0, 1, count)
    at = np.asarray(t) * rate
    k = np.clip(at.astype(int), 0, count - 2)
    return low + (high - low) * (points[k] + (points[k + 1] - points[k]) * ease(at - k))


# ── Many small events ────────────────────────────────────────────────────────────────────────────

def put(out, at, x, level=1.0, pan=0.0):
    """Add a sound at a time, in seconds. A stereo track gets it at a place from -1 to 1."""
    a = int(round(at * RATE))
    if a < 0:
        x, a = x[-a:], 0
    n = min(len(x), len(out) - a)
    if n <= 0:
        return
    if out.ndim == 1:
        out[a:a + n] += level * x[:n]
    elif x.ndim == 2:
        out[a:a + n] += level * x[:n] * sides(pan) * np.sqrt(2)
    else:
        out[a:a + n] += level * x[:n, None] * sides(pan) * np.sqrt(2)


def sides(pan):
    """The gain of the left and of the right for a place from -1 to 1, with the same power at each place."""
    angle = (np.clip(pan, -1, 1) + 1) * np.pi / 4
    return np.stack([np.cos(angle), np.sin(angle)], axis=-1)


def poisson(rng, seconds, rate):
    """Times by chance. `rate` is events in one second, as a number or as a function of the time."""
    most = rate if np.isscalar(rate) else float(np.max(rate(np.linspace(0, seconds, 400))))
    if most <= 0:
        return np.zeros(0)
    times = np.sort(rng.uniform(0, seconds, rng.poisson(most * seconds)))
    return times if np.isscalar(rate) else times[rng.uniform(0, most, len(times)) < rate(times)]


def scatter(rng, seconds, times, levels, grains, wide=None):
    """Many events, each one of a handful of grains. With `wide`, each event has a place of its own."""
    n = int(round(seconds * RATE))
    which = rng.randint(0, len(grains), len(times))
    tail = max(map(len, grains))
    out = np.zeros((n + tail, 2 if wide is not None else 1))
    place = sides(rng.uniform(-wide, wide, len(times)) if wide is not None else np.zeros(len(times))) * np.sqrt(2)
    at = np.clip((np.asarray(times) * RATE).astype(int), 0, n - 1)
    for k, grain in enumerate(grains):
        own = which == k
        if not own.any():
            continue
        for side in range(out.shape[1]):
            train = np.zeros(n)
            np.add.at(train, at[own], np.asarray(levels)[own] * (place[own, side] if wide is not None else 1.0))
            out[:n + len(grain) - 1, side] += oaconvolve(train, grain)
    out = out[:n]
    return out if wide is not None else out[:, 0]


def power_law(rng, count, steep=1.6, low=0.03):
    """Levels of events that are small most of the time and large now and then, as the crackle of paper and of fire is."""
    u = rng.uniform(0, 1, count)
    return np.sqrt(low ** (1 - u ** steep))


# ── The level and the place of a sound ───────────────────────────────────────────────────────────

def weighted(x):
    """The weighting of a loudness meter (BS.1770) at 48 kHz."""
    return sosfilt(np.array([[1.53512485958697, -2.69169618940638, 1.19839281085285, 1.0, -1.69065929318241, 0.73248077421585],
                             [1.0, -2.0, 1.0, 1.0, -1.99004745483398, 0.99007225036621]]), x, axis=0)


def loudness(x, window=0.2, part=1.0):
    """The loudness of the loudest part of a sound, in LUFS. The window is as long as an ear adds up a short sound. A
    sound that is shorter than it is quieter to an ear than its peak says, and this says so too. With a `part` under 1,
    it is the loudness that this part of the windows stays under: one gust does not make a wind loud."""
    size = int(window * RATE)
    y = x if x.ndim == 2 else np.stack([x, x], axis=1)
    y = weighted(np.concatenate([y, np.zeros((size, 2))]) if part == 1.0 else y)
    total = np.cumsum(np.concatenate([[0.0], np.sum(np.square(y, dtype=np.float64), axis=1)]))
    sums = total[size:] - total[:len(total) - size] if len(total) > size else total[-1:]
    return float(-0.691 + 10 * np.log10((np.max(sums) if part == 1.0 else np.quantile(sums[::RATE // 50], part)) / size + 1e-14))


@functools.lru_cache(maxsize=2)
def small_room(seconds=0.75):
    """The room that all the effects of a film share: first some single echoes of its walls, then a short tail that is
    darker as it dies and is not the same at the two sides. A sound that goes in with a level comes out with that level."""
    rng = np.random.RandomState(1871)
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    out = np.zeros((n, 2))
    for low, high, part in ((140, 500, 0.95), (500, 1500, 0.85), (1500, 4200, 0.6), (4200, 9000, 0.36)):
        out += through(rng.normal(size=(n, 2)), low, high) * dies(t, seconds * part)[:, None]
    out *= np.clip((t - 0.006) / 0.012, 0, 1)[:, None] ** 0.6
    f = np.fft.rfftfreq(n, 1 / RATE)
    power = np.abs(np.fft.rfft(out, axis=0)) ** 2
    out /= np.sqrt(power[(f > 300) & (f < 3000)].mean())
    for k in range(9):
        for side in range(2):
            out[int((0.007 + 0.034 * (k / 9) ** 1.2 + rng.uniform(0, 0.004)) * RATE), side] += 0.22 * (1 - k / 11) * rng.choice((-1, 1))
    return edges(out, 0.0, 0.08)


def hall(rng, x, seconds, level, dark=5200.0, before=0.018):
    """A large space around one sound: a tail that is another one at each side, and darker as it dies. A blow of a film is
    made with its space, because a small room makes a large thing small. `level` is the tail beside the sound."""
    n = int(seconds * RATE)
    t = np.arange(n) / RATE
    answer = np.zeros((n, 2))
    for low, high, part in ((45, 160, 1.0), (160, 500, 0.95), (500, 1500, 0.8), (1500, 3500, 0.55), (3500, 9000, 0.35)):
        if low < dark:
            answer += through(rng.normal(size=(n, 2)), low, min(high, dark * 1.4)) * dies(t, seconds * part)[:, None]
    answer *= ease((t - before) / 0.05)[:, None]
    for k in range(7):
        for side in range(2):
            answer[int((before * 0.5 + 0.012 * k + rng.uniform(0, 0.011)) * RATE), side] += 5.0 * (1 - k / 9) * rng.choice((-1, 1))
    answer /= np.sqrt(np.sum(answer ** 2, axis=0))
    dry = x if x.ndim == 2 else np.stack([x, x], axis=1)
    mono = dry.mean(axis=1)
    out = np.zeros((len(dry) + n, 2))
    out[:len(dry)] = dry
    for side in range(2):
        out[:-1, side] += level * oaconvolve(mono, answer[:, side])
    return edges(out, 0.0, 0.3 * seconds)


def far(x, distance):
    """What the air takes from a sound that comes from a distance in meters: the level falls, and the top goes first.
    A film does not let a far sound fall as much as the air does, so a doubling is 3.5 dB and not 6."""
    distance = max(0.3, distance)
    level = distance ** -0.58
    if distance > 1.5:
        x = through(x, None, max(1400.0, 19000.0 * (1.5 / distance) ** 0.55), order=1)
    return x * level


def wet(distance):
    """How much of a sound goes to the room. A near sound is dry."""
    return float(np.clip(0.17 * max(0.3, distance) ** 0.55, 0.08, 1.1))


def place(x, pan):
    """Put a sound between the two speakers. `pan` is one place, or a line of places from the start to the end of it. A
    sound that has two sides of its own keeps them, and leans to its place."""
    line = np.interp(np.linspace(0, 1, len(x)), np.linspace(0, 1, len(pan)), pan) if np.ndim(pan) else np.full(len(x), float(pan))
    gain = sides(line) * np.sqrt(2)
    if x.ndim == 1:
        return x[:, None] * gain
    middle, side = x.mean(axis=1), (x[:, 0] - x[:, 1]) / 2 * (1 - 0.6 * np.abs(line))
    return np.stack([middle * gain[:, 0] + side, middle * gain[:, 1] - side], axis=1)
