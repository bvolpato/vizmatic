"""The level of a score that brings each scene inside its target, for mix.py and "level": "auto".

One level is right for most of a film. A scene whose music is outside the target gets a level of its own, and no more than
it needs: the score keeps its loud scenes and its quiet ones. The fader moves one time at a change of scene, and slower than
a score moves by itself, so nobody hears a hand. Inside a scene it stays where it is, and it never follows the voice. The
loudest moment of the score stays the loudest one: the author put it there."""
from dataclasses import dataclass

import numpy as np

import meter

FRAMES = 100       # The fader has one place for each hundredth of a second.
SPEED = 1.0        # Decibels in one second, at most.
SHORTEST = 4.0     # A small move takes this long too, in seconds.
MOST = 6.0         # A scene moves by this much at most beside the others, in decibels.
MARGIN = 0.3       # A scene that must move goes this far inside its target, in LU.
TURNS = 16         # A move takes a part of the scenes at its sides, so the levels are found in some turns.
OUTSIDE = 2.0      # How much a scene outside the target counts beside one that is inside and not in the middle of it.
KEPT = 0.1         # The loudest moment of a score stays this many decibels over the moments of the other scenes, at least.
LEAD = 0.3         # A moment that leads the other scenes by less than this is not one that the author made the loudest.
MOMENT = 3.0       # The loudest moment of a score is its loudest passage of this many seconds.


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
    kept: int | None = None   # The scene that holds the loudest moment of the score, before and after the moves.
    at: float = 0.0           # When that moment is.
    held: bool = False        # Another scene is lower, or that scene less low, so that it stays.


def step(x):
    """A move from 0 to 1 whose speed starts and ends at 0. It is at most two times as fast as a straight one."""
    x = np.clip(x, 0.0, 1.0)
    return x - np.sin(2 * np.pi * x) / (2 * np.pi)


def changes(scenes):
    """The time of each change of scene: the middle of the pause between two scenes."""
    return [(before.end + after.start) / 2 for before, after in zip(scenes, scenes[1:])]


def curve(scenes, moves, frames):
    """Where the fader is, for each hundredth of a second."""
    at, longer = (np.arange(frames) + 0.5) / FRAMES, 1.0
    for _ in range(8):
        gain = np.full(frames, float(moves[0]))
        for middle, old, new in zip(changes(scenes), moves, moves[1:]):
            seconds = longer * max(SHORTEST, 2 * abs(new - old) / SPEED)
            gain += (new - old) * step((at - middle) / seconds + 0.5)
        # The moves at the two sides of a short scene can add up.
        fastest = float(np.abs(np.diff(gain)).max()) * FRAMES
        if fastest <= SPEED * 1.01:
            break
        longer *= fastest / SPEED
    return gain


def base(levels, low, high):
    """The level of all scenes. It is right for most of them: a scene that is far from the others gets a move of its own, and
    does not move the others. A scene that no move can bring inside does not count for more than one that a move can."""
    tried = np.arange(-400, 401) / 10
    under = np.asarray(levels)[None, :] - tried[:, None]
    outside = np.clip(np.maximum(low - under, under - high), 0.0, MOST)
    cost = OUTSIDE * outside.sum(axis=1) + np.abs(under - (low + high) / 2).sum(axis=1)
    best = np.flatnonzero(cost <= cost.min() + 1e-6)
    return float(tried[best[len(best) // 2]])


class Moments:
    """The loudest moment of a score in each scene, for each place of the fader."""

    def __init__(self, music, scenes):
        size = int(MOMENT * meter.RATE)
        total = np.concatenate([[0.0], np.cumsum(music, dtype=np.float64)])
        starts = np.arange(0, max(1, len(music) - size + 1), meter.STEP)
        self.power = (total[np.minimum(starts + size, len(music))] - total[starts]) / size
        self.at = (starts + size / 2) / meter.RATE
        # The music of a scene starts with its first word, so the pause before it has the end of the scene before.
        self.scene = np.searchsorted([scene.start for scene in scenes[1:]], self.at)
        self.count = len(scenes)

    def loudest(self, gain):
        """The loudest moment of each scene in LUFS, and its time. `gain` is a place of the fader for each hundredth of a second."""
        heard = meter.lufs(self.power) + np.interp(self.at * FRAMES, np.arange(len(gain)) + 0.5, gain)
        tops, times = np.full(self.count, -np.inf), np.zeros(self.count)
        for scene in range(self.count):
            own = np.flatnonzero(self.scene == scene)
            if len(own):
                at = own[np.argmax(heard[own])]
                tops[scene], times[scene] = heard[at], self.at[at]
        return tops, times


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
    # Where most scenes are far away from the others, the level still leaves each near scene in the reach of its own move.
    level = min(base([levels[k] for k in scored], low, high), min(levels[k] for k in scored) - low + MOST)
    places = (np.arange(len(music)) / meter.RATE) * FRAMES
    stretch = lambda gain: np.interp(places, np.arange(frames) + 0.5, gain).astype(np.float32)
    moments = Moments(music, scenes)
    tops, times = moments.loudest(np.zeros(frames))
    # A film with one scene, or with its loudest moment in a scene with no words over music, has nothing to keep.
    first = int(np.argmax(tops))
    leads = len(tops) > 1 and tops[first] - np.delete(tops, first).max() >= LEAD
    moves, held, own = np.zeros(len(scored)), False, np.array(scored) == first
    for turn in range(TURNS):
        # A scene with no music is on the way from one scene to the next.
        everywhere = np.interp(np.arange(len(scenes)), scored, moves)
        place = curve(scenes, everywhere, frames)
        gain = stretch(level + place)
        now = np.array([measured(voice, music * 10 ** (gain / 10), scenes[k].where) or np.nan for k in scored])
        tops, times = moments.loudest(place)
        if turn == TURNS - 1:
            break
        wrong = np.nan_to_num(np.maximum(0.0, now - high) - np.maximum(0.0, low - now))
        new = np.clip(moves + wrong, -MOST, MOST)
        if leads:
            # No other scene gets louder than the moment that the author made the loudest one. It goes down as far as its
            # target allows. Then the scene of that moment does not go down, and then the other scene does not go up.
            then = tops + np.interp(np.arange(len(scenes)), scored, new - moves)
            louder = np.where(own, 0.0, np.maximum(0.0, then[scored] - then[first] + KEPT))
            held = held or bool(louder.max() > 0.01)
            down = np.minimum(louder, np.nan_to_num(np.maximum(0.0, limits[1] - 0.05 - now + (new - moves))))
            up = min((louder - down).max(), max(0.0, -float(new[own].sum())))
            down = np.maximum(down, louder - up)
            new = np.clip(np.where(own, new + up, new - down), -MOST, MOST)
        if np.abs(new - moves).max() < 0.02:
            break
        moves = new
    heard = [None] * len(scenes)
    for k, under in zip(scored, now):
        heard[k] = None if np.isnan(under) else float(under)
    return Ride(gain, level, [float(move) for move in everywhere], heard, first if leads else None, float(times[first]), held)
