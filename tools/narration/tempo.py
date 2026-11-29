"""The beat of a score, and the words that land on it.

The voice is as long as it is, so the only time that can move is the silence before a take. `align` makes that
silence longer, until the moment of the plan is on a beat or on a bar. The silence that it adds is the `wait` of the
hold before the take, in timing.json. It starts each time from the holds of script.json, which belong to the author,
so it gives the same timing however many times it runs, and script.json never changes.

This module has no dependency but harmony.py, which has none."""
import copy
import math
import re
from dataclasses import dataclass

import harmony

TEMPO, METER, MAX_WAIT, KEY, MOOD = 100.0, 4, 2.0, "D major", "wonder"
NEAR = 0.03    # Seconds. A moment that is nearer to the grid than this is on it: nobody hears the difference.
TICK = 0.0005  # Seconds. Less than this is the rounding of the times.


def words_of(text):
    """The words of a text as a cue of the film reads them: its letters and its digits, without case and
    punctuation. A period stays inside a number, such as 3.8."""
    return [word.strip(".") for word in re.sub(r"[^\w.]|_", " ", text.lower()).split() if word.strip(".")]


@dataclass(frozen=True)
class Place:
    """Where a section starts, or where a moment is."""
    field: str     # Its place in score.json, such as moments[2].
    label: str     # What a person reads, such as: call/3 "High".
    spoken: float  # Its time in the narration, in seconds.
    beat: int      # The beat of the film that it is on. The first beat of the film is 0.
    wait: float    # The silence that was added for it, in seconds.
    given: dict    # Its entry in score.json.
    exact: bool = True  # False for a moment with no grid: its sound is at its time, and not on a beat.


@dataclass(frozen=True)
class Score:
    """A plan on the beats of one timing."""
    timing: dict     # The timing with the silence of the plan in its holds.
    sections: list   # A Place for each section.
    ends: list       # The beat where each section ends. The last one can be None: the end of the film.
    moments: list    # A Place for each moment.
    problems: list   # (field, what is wrong, what to do), for moments that cannot be where the plan wants them.


def filled(plan, scenes):
    """A plan with its defaults. Without sections, each scene of the film is one."""
    return {
        "tempo": float(plan.get("tempo", TEMPO)), "meter": plan.get("meter", METER), "maxWait": float(plan.get("maxWait", MAX_WAIT)),
        "key": plan.get("key") or key_of_chords(plan) or KEY, "mood": plan.get("mood", MOOD), "arc": not plan.get("sections"),
        "sections": plan.get("sections") or [{"scene": scene["id"]} for scene in scenes], "moments": plan.get("moments", []),
    }


def key_of_chords(plan):
    """The key of a plan that names chords and no key."""
    rows = [given["chords"].split() if isinstance(given["chords"], str) else given["chords"] for given in plan.get("sections") or [] if "chords" in given]
    return harmony.key_for(rows)


def authored(header, scenes, measured):
    """The timing with the silence that the author wrote: the holds and the lead of the script, and no wait."""
    out = copy.deepcopy(measured)
    out["lead"] = header["lead"]
    out.pop("wait", None)
    for scene, own in zip(out["scenes"], scenes):
        for take, beat in zip(scene["beats"], own["beats"]):
            take["hold"] = beat["hold"]
            take.pop("wait", None)
    return out


def offset_of(anchor, take):
    """The time of an anchor from the start of its take. None when the voice does not say its word."""
    late = anchor.get("edge") == "end"
    if "word" not in anchor:
        return take["duration"] if late else 0.0
    spoken = [(part, word) for word in take["words"] for part in words_of(word["text"])]
    wanted = words_of(anchor["word"])
    found = [at for at in range(len(spoken) - len(wanted) + 1) if [part for part, _ in spoken[at:at + len(wanted)]] == wanted]
    if not found:
        return None
    at = found[-1 if anchor.get("last") else 0]
    return spoken[at + len(wanted) - 1][1]["end"] if late else spoken[at][1]["start"]


def label_of(anchor):
    word = f' "{anchor["word"]}"' if "word" in anchor else ""
    return f'{anchor["scene"]}/{anchor.get("beat", 0)}{word}{" end" if anchor.get("edge") == "end" else ""}'


def opens(anchor, scenes):
    """True for a section that names the first beat of the film: its music starts with the film."""
    return anchor["scene"] == scenes[0]["id"] and anchor.get("beat", 0) in (0, -len(scenes[0]["beats"])) and "word" not in anchor and anchor.get("edge") != "end"


def align(base, plan):
    """Put the moments of a plan on its beats. `base` is a timing with the holds of the author."""
    plan = filled(plan, base["scenes"])
    beat, meter = 60.0 / plan["tempo"], plan["meter"]
    timing, problems = copy.deepcopy(base), []
    counts = {scene["id"]: len(scene["beats"]) for scene in base["scenes"]}
    anchors = {}
    for kind in ("moments", "sections"):
        for index, given in enumerate(plan[kind]):
            # A mark of the picture is at its own time: the picture follows the voice, so the voice cannot wait for it.
            for part in () if "mark" in given else ("start", "until") if "until" in given else ("start",):
                anchor = given["until"] if part == "until" else given
                key = anchor["scene"], anchor.get("beat", 0) % counts[anchor["scene"]]
                anchors.setdefault(key, []).append((kind if part == "start" else "until", index, anchor))
    sections, ends, moments = [None] * len(plan["sections"]), [None] * len(plan["sections"]), [None] * len(plan["moments"])
    now, origin, silence = timing["lead"], 0, (timing, "lead")
    for scene in timing["scenes"]:
        for index, take in enumerate(scene["beats"]):
            here = []
            for kind, at, anchor in anchors.get((scene["id"], index), ()):
                offset = offset_of(anchor, take)
                if offset is None:
                    field = f"sections[{at}].until" if kind == "until" else f"{kind}[{at}]"
                    said = " ".join(word["text"] for word in take["words"])
                    problems.append((f"{field}.word", f'the voice does not say "{anchor["word"]}" at that place', f"The beat {scene['id']}/{index} says: {said}"))
                else:
                    here.append((offset, kind, at, anchor))
            here.sort(key=lambda entry: entry[0])
            # One moment of a take can be put on the grid. A moment that the author lists comes before a section, and a
            # section that starts on a word comes before one that starts with the take: there is silence before a take.
            free = [entry for entry in here if entry[1] != "until" and entry[3].get("grid") != "none" and not (entry[1] == "sections" and opens(entry[3], base["scenes"]))]
            first = min(free, key=lambda entry: (entry[1] != "moments", entry[1] == "sections" and entry[0] == 0, entry[2])) if free else None
            wait = 0.0
            if first:
                offset, kind, at, anchor = first
                bar = anchor.get("grid") == "bar"
                # A bar counts from the start of its section. A section that starts in the same take moves with the take.
                inside = [entry for entry in here if entry[1] == "sections" and entry[0] < offset]
                step, zero = (beat * meter, origin * beat) if bar and not inside else (beat, 0.0)
                wait = round(-(now + offset - zero) % step, 3)
                wait = 0.0 if wait > step - TICK - 0.0005 else wait
                if wait > plan["maxWait"] and kind == "sections" and "grid" not in anchor:
                    # The author did not ask for the beat here, so the music starts on the nearest one.
                    first, wait = None, 0.0
                elif wait > plan["maxWait"]:
                    problems.append((f"{kind}[{at}]", f"{label_of(anchor)} needs {wait:.2f} s of silence before its take to reach the next {'bar' if bar else 'beat'}, and \"maxWait\" allows {plan['maxWait']:g} s",
                                     f"Raise \"maxWait\" to {math.ceil(wait * 100 - 1e-6) / 100:.2f} or more, change the tempo, or give \"grid\": {'"beat" or "none"' if bar else '"none"'}"))
            for offset, kind, at, anchor in here:
                spoken = now + wait + offset
                on = round(spoken / beat)
                entry = Place(f"{kind}[{at}]", label_of(anchor), spoken, on, wait if first and (kind, at) == first[1:3] else 0.0, anchor, anchor.get("grid") != "none")
                if kind == "until":
                    ends[at] = on
                elif kind == "sections":
                    entry = Place(entry.field, entry.label, spoken, 0 if opens(anchor, base["scenes"]) else on, entry.wait, anchor)
                    sections[at], origin = entry, entry.beat
                else:
                    moments[at] = entry
                    bar = anchor.get("grid") == "bar"
                    if entry.exact and (abs(spoken - on * beat) > NEAR or (bar and (on - origin) % meter)):
                        if first[1:3] != (kind, at):
                            problems.append((entry.field, f"{entry.label} cannot reach the grid: {first[1]}[{first[2]}] is in the same take, and the silence before a take can put one moment on the grid",
                                             'Keep one of the two, split the take in script.json, or give this one "grid": "none" to play its accent at its own time'))
                        elif wait <= plan["maxWait"]:
                            problems.append((entry.field, f"{entry.label} cannot reach a bar: a section starts in the same take, and its bars are {'a beat' if (on - origin) % meter == 1 else f'{(on - origin) % meter} beats'} away from the word", 'Give "grid": "beat", or start the section on this word'))
            if wait:
                where, key = silence
                where[key] = round(where[key] + wait, 6)
                where["wait"] = wait
            now += wait + take["duration"] + take["hold"]
            silence = take, "hold"
        now += timing["gap"]
    total = now + timing["tail"]
    if plan["arc"]:
        # The scenes are the sections. A scene that is shorter than a beat has no music of its own.
        sections = [entry for index, entry in enumerate(sections) if index == 0 or (entry.beat > max(before.beat for before in sections[:index]) and entry.beat * beat <= total - 1)]
        ends = [None] * len(sections)
    placed = [entry for entry in sections if entry]
    for index, (a, b) in enumerate(zip(placed, placed[1:])):
        if b.beat <= a.beat:
            problems.append((b.field, f"starts at {b.beat * beat:.2f} s, and {a.field} starts at {a.beat * beat:.2f} s, so the two overlap",
                             "Give the sections in the order of the film, at least one beat apart"))
    for index, end in enumerate(ends):
        after = sections[index + 1].beat if index + 1 < len(sections) and sections[index + 1] else None
        if end is not None and sections[index]:
            if end <= sections[index].beat:
                problems.append((f"sections[{index}].until", "is not after the start of the section", "Give a later moment, or remove it"))
            elif after is not None and end > after:
                problems.append((f"sections[{index}].until", f"is at {end * beat:.2f} s, and sections[{index + 1}] starts at {after * beat:.2f} s, so the two overlap", "Give an earlier moment, or remove it: a section ends where the next one starts"))
        elif end is None:
            ends[index] = after
    if placed and placed[-1].beat * beat > total - 1:
        problems.append((placed[-1].field, "starts in the last second of the film", "Give an earlier moment"))
    return Score(timing, sections, ends, moments, problems)


def waits(measured):
    """The silence that a plan added to a timing, in seconds: one number for the lead, and one for each take."""
    return [measured.get("wait", 0), *(take.get("wait", 0) for scene in measured["scenes"] for take in scene["beats"])]


def on_the_beat(header, scenes, measured, plan):
    """Is the silence of a timing the silence that the plan asks for? Without a plan, no silence is."""
    if plan is None:
        return not any(waits(measured))
    wanted = align(authored(header, scenes, measured), plan)
    return not wanted.problems and waits(wanted.timing) == waits(measured)
