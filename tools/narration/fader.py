"""The level of a score that brings each scene inside its target, for mix.py and "level": "auto".

One level is right for most of a film. A scene whose music is outside the target gets a level of its own, and no more than
it needs: the score keeps its loud scenes and its quiet ones. The fader moves one time at a change of scene, and slower than
a score moves by itself, so nobody hears a hand. Inside a scene it stays where it is, and it never follows the voice."""
from dataclasses import dataclass

import numpy as np

import meter

FRAMES = 100       # The fader has one place for each hundredth of a second.
SPEED = 1.0        # Decibels in one second, at most.
SHORTEST = 4.0     # A small move takes this long too, in seconds.
MOST = 6.0         # A scene moves by this much at most beside the others, in decibels.
MARGIN = 0.3       # A scene that must move goes this far inside its target, in LU.
TURNS = 12         # A move takes a part of the scenes at its sides, so the levels are found in some turns.
CENTER = 0.15      # How much it counts that the music is in the middle of the target, beside that it is inside.


@dataclass(frozen=True)
class Scene:
    start: float        # The first word, in seconds.
    end: float          # The end of the last word.
    where: np.ndarray   # The samples of its words.


@dataclass(frozen=True)
class Ride:
    gain: np.ndarray    # Decibels, for each sample.
    level: float        # The level of all scenes, in decibels beside the voice.
    moves: list         # What each scene has beside that level.
    under: list         # How far the music is under the voice then, or None in a scene with no music.


def step(x):
    """A move from 0 to 1 whose speed starts and ends at 0. It is at most two times as fast as a straight one."""
    x = np.clip(x, 0.0, 1.0)
    return x - np.sin(2 * np.pi * x) / (2 * np.pi)


def curve(scenes, moves, frames):
    """Where the fader is, for each hundredth of a second."""
    at, longer = (np.arange(frames) + 0.5) / FRAMES, 1.0
    for _ in range(8):
        gain = np.full(frames, moves[0])
        for before, after, old, new in zip(scenes, scenes[1:], moves, moves[1:]):
            seconds = longer * max(SHORTEST, 2 * abs(new - old) / SPEED)
            # The middle of the move is in the pause between the two scenes.
            gain += (new - old) * step((at - (before.end + after.start) / 2) / seconds + 0.5)
        # The moves at the two sides of a short scene can add up.
        fastest = float(np.abs(np.diff(gain)).max()) * FRAMES
        if fastest <= SPEED * 1.01:
            break
        longer *= fastest / SPEED
    return gain


def base(levels, low, high):
    """The level of all scenes: it leaves little to move, and it puts the music near the middle of the target."""
    tried = np.arange(-400, 401) / 10
    under = np.asarray(levels)[None, :] - tried[:, None]
    outside = np.maximum(0.0, np.maximum(low - under, under - high))
    cost = np.square(outside).sum(axis=1) + CENTER * np.square(under - (low + high) / 2).sum(axis=1)
    return float(tried[np.argmin(cost)])


def ride(voice, music, scenes, limits, measured):
    """The fader of a film. `voice` and `music` are powers, the music as it is at a level of 0, and `measured` says how far
    the one is under the other over some samples."""
    inside = min(MARGIN, (limits[1] - limits[0]) / 4)
    low, high = limits[0] + inside, limits[1] - inside
    frames = int(np.ceil(len(music) / meter.RATE * FRAMES)) + 1
    levels = [measured(voice, music, scene.where) for scene in scenes]
    scored = [k for k, level in enumerate(levels) if level is not None]
    if not scored:
        return Ride(np.zeros(len(music), dtype=np.float32), 0.0, [0.0] * len(scenes), levels)
    level = base([levels[k] for k in scored], low, high)
    places = (np.arange(len(music)) / meter.RATE) * FRAMES
    stretch = lambda gain: np.interp(places, np.arange(frames) + 0.5, gain).astype(np.float32)
    moves = np.zeros(len(scored))
    for _ in range(TURNS):
        # A scene with no music is on the way from one scene to the next.
        everywhere = np.interp(np.arange(len(scenes)), scored, moves)
        gain = stretch(level + curve(scenes, everywhere, frames))
        now = [measured(voice, music * 10 ** (gain / 10), scenes[k].where) for k in scored]
        wrong = np.array([max(0.0, under - high) - max(0.0, low - under) if under is not None else 0.0 for under in now])
        if np.abs(wrong).max() < 0.02:
            break
        moves = np.clip(moves + wrong, -MOST, MOST)
    heard = [None] * len(scenes)
    for k, under in zip(scored, now):
        heard[k] = under
    return Ride(gain, level, [float(move) for move in everywhere], heard)
