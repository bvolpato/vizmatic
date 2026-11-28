"""The work of a mix engineer on a voice and on a score, for mix.py. Each step keeps its input as it is and
returns a new track. All times are in seconds and all levels in decibels."""
import numpy as np
from scipy.ndimage import maximum_filter1d, uniform_filter1d
from scipy.signal import butter, oaconvolve, sosfilt, sosfiltfilt

import soundbed

# Where a voice is made of: its first overtones, its vowels and most of its consonants.
VOICE_BAND = (220.0, 5200.0)
WIDEN = 0.09  # A word starts before its first loud sample and ends after its last one, by about this much.


def spoken(voice, rate):
    """Where the voice speaks, for each hundredth of a second. A gap inside a word is a part of the word."""
    hop = rate // 100
    frames = len(voice) // hop
    energy = np.sqrt(np.mean(voice[: frames * hop].reshape(frames, hop).astype(np.float64) ** 2, axis=1))
    return np.convolve(energy > 0.012, np.ones(2 * round(WIDEN * 100) + 1), mode="same") > 1.5


def _ease(x):
    """A move from 0 to 1 that starts and ends with no speed."""
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def room(speaking, attack, release, min_pause):
    """How much room the voice needs, from 0 to 1, for each hundredth of a second. A pause of the voice that is shorter
    than `min_pause` keeps all of it, so a score does not come up between two sentences. In a longer one the room
    closes in proportion, and all the way in a pause of two times `min_pause`. It closes over `release` and opens over
    `attack`, so it is there by the next word. A pause with less time than these two has a smaller move, and not a
    faster one, so that nobody hears a fader."""
    depth = np.ones(len(speaking))
    edges = np.flatnonzero(np.diff(np.concatenate(([1], speaking.astype(np.int8), [1]))))
    for start, end in zip(edges[::2], edges[1::2]):
        at, time = (np.arange(start, end) + 0.5 - start) / 100, (end - start) / 100
        first, last = start == 0, end == len(speaking)
        closing, opening = 0.0 if first else release, 0.0 if last else attack
        part = min(1.0, time / max(closing + opening, 0.01))
        # What a listener hears as silence. There is one move only at an end of the film, so the silence there counts
        # as a pause of two times its length.
        silence = (2 if first or last else 1) * time + 2 * WIDEN
        closed = np.clip((silence - min_pause) / max(min_pause, 0.01), 0.0, part)
        up = 1.0 if first else _ease(at / (part * closing))
        down = 1.0 if last else _ease((time - at) / (part * opening))
        depth[start:end] = 1 - closed * up * down
    return depth


def carve(score, depth, rate, cut, duck):
    """Make room for a voice in a score. `cut` decibels go from the band of the voice, in the middle of the image,
    where a voice is. `duck` decibels go from all of it. The bass, the air and the sides stay, so the score does
    not sound as if someone moved its fader."""
    middle, side = (score[:, 0] + score[:, 1]) / 2, (score[:, 0] - score[:, 1]) / 2
    low = sosfiltfilt(butter(2, VOICE_BAND[0], "low", fs=rate, output="sos"), middle)
    high = sosfiltfilt(butter(2, VOICE_BAND[1], "high", fs=rate, output="sos"), middle)
    at = np.arange(len(score), dtype=np.float64) * 100 / rate
    open_ = np.interp(at, np.arange(len(depth)) + 0.5, depth)
    # What is left of the middle is the band of the voice. The three parts add up to the score when nothing is cut.
    middle = low + (middle - low - high) * 10 ** (-cut * open_ / 20) + high
    return (np.stack([middle + side, middle - side], axis=1) * 10 ** (-duck * open_ / 20)[:, None]).astype(np.float32)


def voice_band(track, rate):
    """What one channel has in the band of the voice, where it can cover a word."""
    return sosfilt(butter(4, (300.0, 4000.0), "band", fs=rate, output="sos"), track).astype(np.float32)


def band_level(track, where, rate):
    """The level of a track in the band of the voice, in the samples of `where`. A stereo track gives its louder side."""
    sides = track[:, None] if track.ndim == 1 else track
    return max(soundbed.decibels(voice_band(sides[:, k], rate)[where]) for k in range(sides.shape[1]))


def _rms(x, size):
    """The RMS over a window. A running sum can end a little under zero, so it is held at zero."""
    return np.sqrt(np.maximum(0.0, uniform_filter1d(x * x, size))) + 1e-9


def _bell(x, rate, at, gain, q):
    """A bell of an equalizer (the cookbook of Bristow-Johnson)."""
    a, w = 10 ** (gain / 40), 2 * np.pi * at / rate
    alpha, c = np.sin(w) / (2 * q), np.cos(w)
    b0, b1, b2, a0, a1, a2 = 1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a
    return sosfilt(np.array([[b0, b1, b2, a0, a1, a2]]) / a0, x)


def _shelf(x, rate, at, gain):
    """A shelf for the air over a frequency."""
    a, w = 10 ** (gain / 40), 2 * np.pi * at / rate
    c, beta = np.cos(w), np.sin(w) * np.sqrt(a) * np.sqrt(2)
    b = [a * ((a + 1) + (a - 1) * c + beta), -2 * a * ((a - 1) + (a + 1) * c), a * ((a + 1) + (a - 1) * c - beta)]
    d = [(a + 1) - (a - 1) * c + beta, 2 * ((a - 1) - (a + 1) * c), (a + 1) - (a - 1) * c - beta]
    return sosfilt(np.array([[*b, *d]]) / d[0], x)


def _tame_hiss(x, rate):
    """The hiss of an "s": where the top is loud beside the rest, take a part of it."""
    hiss = sosfiltfilt(butter(2, (5200, 9500), "band", fs=rate, output="sos"), x)
    fast = int(0.008 * rate)
    return x - hiss * np.clip((_rms(hiss, fast) / _rms(x, fast) - 0.34) * 1.6, 0, 0.55)


def _even_out(x, rate):
    """What is over the threshold is louder by a third only. The gain looks 5 ms ahead."""
    level = _rms(x, int(0.02 * rate))
    loud = level[level > 0.012]
    if not len(loud):
        return x
    wanted = np.minimum(1.0, (np.percentile(loud, 55) / maximum_filter1d(level, int(0.01 * rate))) ** (1 - 1 / 3))
    return x * uniform_filter1d(wanted, int(0.05 * rate))


def polish(voice, rate):
    """The chain of a studio for one voice: clean the bass, take some mud, give it presence and air, tame the hiss
    of an "s", even out its level, and put it in a small room. Returns a stereo track with the level of the voice
    that came in."""
    x = sosfilt(butter(2, 78, "high", fs=rate, output="sos"), voice.astype(np.float64))
    x = _bell(x, rate, 280, -2.2, 1.0)
    x = _bell(x, rate, 3400, 2.4, 0.8)
    x = _shelf(x, rate, 9500, 2.5)
    x = _even_out(_tame_hiss(x, rate), rate)
    # The room: short, dark, and different at the two sides.
    n = int(0.42 * rate)
    s, noise = np.arange(n) / rate, np.random.default_rng(7)
    out = np.empty((len(x), 2), dtype=np.float32)
    for side in range(2):
        tail = sosfilt(butter(2, (260, 5200), "band", fs=rate, output="sos"), noise.normal(size=n) * np.exp(-s * 13))
        tail[: int(0.009 * rate)] = 0
        out[:, side] = x + oaconvolve(x, tail / np.sqrt(np.sum(tail * tail)), mode="full")[: len(x)] * 10 ** (-21 / 20)
    where = np.abs(voice) > 0.003
    if where.any():
        out *= np.sqrt(np.mean(np.square(voice[where], dtype=np.float64)) / max(1e-12, np.mean(np.square(out[where], dtype=np.float64))))
    return out
