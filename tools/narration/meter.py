"""The loudness of a sound as a broadcast meter hears it (ITU-R BS.1770), for mix.py, fader.py and loudness.py.

A meter weights each channel for the ear, adds the powers of the channels, and leaves out what is silent. So one sound at
both sides is 3 LU louder than at one side. A track with one channel plays at both sides of a film, and is measured as it
plays. All levels are in LUFS or in LU, and all times in seconds."""
import numpy as np
from scipy.signal import resample_poly

from acoustics import RATE, weighted

BLOCK, STEP = RATE * 4 // 10, RATE // 10  # A block of the gate is 400 ms long, and the next one starts 100 ms later.
SILENT = -70.0  # A meter hears nothing under this.


def stereo(track):
    """Both channels of a track, as it plays in a film."""
    return np.repeat(track.reshape(-1, 1), 2, axis=1) if track.ndim == 1 or track.shape[1] == 1 else track


def power(track):
    """The weighted power of a track, for each sample. The powers of two tracks can be compared over the same samples."""
    total = np.zeros(len(track), dtype=np.float32)
    for side in range(2) if track.ndim == 2 and track.shape[1] == 2 else (0, 0):
        total += np.square(weighted((track if track.ndim == 1 else track[:, side]).astype(np.float64))).astype(np.float32)
    return total


def lufs(mean):
    """The loudness of a mean of the power."""
    return -0.691 + 10 * np.log10(np.maximum(mean, 1e-15))


def blocks(sound):
    """The mean of the power in each block."""
    total = np.concatenate([[0.0], np.cumsum(sound, dtype=np.float64)])
    starts = np.arange(0, len(sound) - BLOCK + 1, STEP)
    return (total[starts + BLOCK] - total[starts]) / BLOCK


def integrated(sound):
    """The loudness of a power over all of it, with the two gates of the standard: a block under -70 LUFS does not count,
    and then a block that is 10 LU or more under the others does not count. A pause is not a quiet sound. What is shorter
    than a block is one block."""
    heard = blocks(sound) if len(sound) >= BLOCK else np.atleast_1d(np.mean(sound, dtype=np.float64) if len(sound) else 0.0)
    heard = heard[lufs(heard) > SILENT]
    if not len(heard):
        return SILENT
    return float(lufs(heard[lufs(heard) > lufs(heard.mean()) - 10].mean()))


def loudest(sound):
    """The loudest 400 ms of a power, and the time of its middle."""
    if len(sound) < BLOCK:
        return float(lufs(np.sum(sound, dtype=np.float64) / BLOCK)), len(sound) / RATE / 2
    heard = blocks(sound)
    at = int(np.argmax(heard))
    return float(lufs(heard[at])), (at * STEP + BLOCK / 2) / RATE


def true_peak(track):
    """The peak of a track between its samples too, in dBFS: it is played at four times the rate, as the standard says."""
    top = float(np.abs(track).max()) if len(track) else 0.0
    if top <= 0:
        return -np.inf
    found, size, edge = top, RATE, 64
    for start in range(0, len(track), size):
        part = track[max(0, start - edge):start + size + edge]
        # A second whose samples are far under the top has no peak over it.
        if np.abs(part).max() > 0.5 * top:
            found = max(found, float(np.abs(resample_poly(part.astype(np.float64), 4, 1, axis=0)).max()))
    return 20 * np.log10(found)
