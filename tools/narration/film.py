"""What the narration tools share: the checked files of a film, the place of each beat, and how a tool starts.

A film folder holds `script.json` (what the voice says), `timing.json` (the measured voice, written by
`voice.py`), and `film.json` (the particulars of this film). Every tool takes the folder as its first
argument. This module and `checks.py` have no dependency, so each tool can import them whatever its own
dependencies are."""
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
import zlib
from dataclasses import dataclass
from pathlib import Path

import checks
import tempo

# Two times of a timeline are the same time when they differ by less than this: a millisecond.
TICK = 0.001
# A movie ends on a whole frame, so it can be this much longer or shorter than its timeline.
SAME_LENGTH = 0.1
# A meter shows one decimal, so a figure that is nearer to its limit than this is on it.
NEAR = 0.05


class FilmError(Exception):
    """A mistake in the files of the film, or a result that stops the step. The message says what to do."""


def fail(message):
    raise FilmError(message)


@dataclass(frozen=True)
class Film:
    """A film folder whose files passed the checks of one step."""
    root: Path
    shown: str        # The folder as the person named it, for the commands that a tool suggests.
    given: dict       # film.json as written.
    script: dict      # script.json.
    timing: dict      # timing.json, for a step that reads it.
    plan: dict | None = None  # score.json, for a film whose score is composed.

    @property
    def voice(self):
        return checks.voice_of(self.given)

    @property
    def output(self):
        """The name of the movie in dist/, without its extension."""
        return self.given.get("output", Path(self.given.get("entry", "film.ts")).stem)

    @property
    def mix(self):
        mix = self.given.get("mix", {})
        if self.plan is not None:
            # The score step makes the music of a film with a plan, so the film names a WAV only when it wants another place.
            mix = {**mix, "music": {"wav": checks.COMPOSED, **mix.get("music", {})}}
        return {
            # Two films must not share their chords, so the default seed comes from the name of the film.
            "seed": mix.get("seed", zlib.crc32(self.output.encode()) % 1000),
            "levels": {**checks.LEVELS, **mix.get("levels", {})},
            "swells": mix.get("swells"),
            "chimes": mix.get("chimes"),
            "effects": mix.get("effects"),
            # -13 and -13.0 are one level, and a mix does not go stale when one is written as the other.
            "music": {key: value if isinstance(value, str) else float(value) for key, value in {**checks.MUSIC, **mix["music"]}.items()} if "music" in mix else None,
            "polish": mix.get("polish", False),
            # A film that names its loudness in the target only is made at that loudness.
            "loudness": next((float(given["loudness"]) for given in (mix, mix.get("target", {})) if "loudness" in given), None),
            "peak": float(mix["target"]["peak"]) if "peak" in mix.get("target", {}) else None,
            # The target is what a mix is measured against, so a change of it is a new mix only where the mix follows it.
            "under": self.target["under"] if mix.get("music", {}).get("level") == "auto" else None,
        }

    @property
    def target(self):
        """What the mix is measured against: how far the music is under the voice, the loudness, and the true peak. A pad is
        a floor under the film and not a score, so with no target of its own it is only held off the voice."""
        mix = self.given.get("mix", {})
        given = mix.get("target", {})
        low, high = given.get("under", checks.TARGET["under"])
        scored = "music" in mix or self.plan is not None
        return {
            "under": [float(low), float(high) if scored or "under" in given else None],
            # A film that names no loudness is measured against the one that it is made at.
            "loudness": float(given.get("loudness", mix.get("loudness", checks.LOUDNESS))),
            "peak": float(given.get("peak", checks.TARGET["peak"])),
        }

    @property
    def score_wav(self):
        """The WAV that the score step writes, as a path relative to film.json."""
        return self.mix["music"]["wav"]

    @property
    def score_seed(self):
        seed = (self.plan or {}).get("seed")
        return self.mix["seed"] if seed is None else seed

    def movie(self, words, options, writes=False):
        """The movie that a step reads: the path that the command gives, the draft with --draft, or the
        delivered film in dist/. A movie that is not there is an error that says where a movie is. A step
        that writes the movie takes one inside the folder of the film only."""
        delivered = self.root / "dist" / f"{self.output}.mp4"
        draft = delivered.with_name(f"{self.output}-draft.mp4")
        if words:
            chosen = Path(words[0])
        else:
            chosen = draft if "--draft" in options else delivered
        if writes and not chosen.resolve().is_relative_to(self.root.resolve()):
            fail(f"{chosen} is outside the folder of the film, and a step writes only inside that folder. Copy the movie into {self.shown}/dist, or run the step in the folder of that movie")
        if chosen.exists():
            return chosen
        if chosen == delivered and draft.exists():
            fail(f"dist/{delivered.name} is missing, and a draft is there. Add --draft to read dist/{draft.name}")
        fail(f"{chosen} is missing. Build the film first: {self.next('build', '--draft' if chosen == draft else '')}")

    def next(self, step, more=""):
        """The command of the next step, for the last line of a tool."""
        return f"vizmatic narrated {step} {self.shown}{' ' + more if more else ''}"


def open_film(root, step, looks=None, shown=None):
    """Check the files of a film for one step. Every problem is one line, and all of them stop the step."""
    shown = shown or os.environ.get("VIZMATIC_FOLDER") or "."
    lines, given, written, measured, plan = checks.problems(root, step, looks, shown)
    if lines:
        fail("\n".join(lines))
    return Film(root, shown, given, written, measured, plan)


def uses_marks(given):
    """True when an effect of film.json is on a mark of the picture, so that the mix needs the marks of the film."""
    effects = given.get("mix", {}).get("effects") or []
    return any("mark" in anchor for spec in effects for anchor in (spec, spec.get("until", {})) if isinstance(anchor, dict))


def plan_marks(plan):
    """The names of the marks of the picture that a plan of a score uses."""
    plan = plan or {}
    places = [place for section in plan.get("sections") or [] for name in checks.GESTURES for place in section.get(name, ())]
    return sorted({place["mark"] for place in [*places, *(plan.get("moments") or [])] if "mark" in place})


def marks(found, score=False):
    """The marks of the scenes for the sound, or None for a film that uses none: in its effects, or with `score` in its
    plan. The marks step writes the file from the scenes. It compiles the film, so the marks have the times of the picture
    as it is then."""
    names = plan_marks(found.plan) if score else []
    if not (names if score else uses_marks(found.given)):
        return None
    path = found.root / checks.MARKS
    remedy = f"Run the marks step first: {found.next('marks')}"
    if not path.exists():
        fail(f"{checks.MARKS} is missing, and {'score.json names a mark' if score else 'film.json has an effect on a mark'} of the picture. {remedy}")
    try:
        written = json.loads(path.read_text())
        rows = [(mark["name"], mark["scene"], float(mark["time"])) for mark in written["marks"]]
        length = float(written["duration"])
    except (ValueError, KeyError, TypeError):
        fail(f"{checks.MARKS} is not whole. {remedy}")
    if abs(length - place(found.timing).total) > SAME_LENGTH:
        fail(f"{checks.MARKS} is of another timing: its film is {length:.2f} s long, and timing.json is {place(found.timing).total:.2f} s. {remedy}")
    missing = [name for name in names if all(name != row[0] for row in rows)]
    if missing:
        fail(f"score.json: no scene marks \"{missing[0]}\". The marks of the film are: {', '.join(sorted({row[0] for row in rows})) or 'none'}. Mark the moment in the scene, with c.mark('{missing[0]}')")
    return [dict(mark, name=name, scene=scene, time=time) for mark, (name, scene, time) in zip(written["marks"], rows)]


@dataclass(frozen=True)
class Beat:
    scene: str
    index: int
    start: float      # Where the take starts in the film, in seconds.
    voice_end: float  # Where the voice of the take ends.
    until: float      # The end of the silence after it.
    take: dict        # The entry of timing.json: say, text, wav, duration, hold, words.


@dataclass(frozen=True)
class Timeline:
    beats: list
    scenes: dict      # The start of each scene, by its id, in the order of the film.
    last_word: float  # The end of the last take.
    total: float      # The length of the film: the last word, one gap, and the tail.
    intro: float
    gap: float

    def beat(self, scene, index):
        """One beat. `scene` is an id or a place in the film, and both count from the end when negative."""
        ids = list(self.scenes)
        if isinstance(scene, int):
            if not -len(ids) <= scene < len(ids):
                fail(f"the film has {len(ids)} scenes, and there is no scene {scene}")
            scene = ids[scene]
        if scene not in self.scenes:
            fail(f'the film has no scene "{scene}". The scenes are: {", ".join(ids)}')
        own = [beat for beat in self.beats if beat.scene == scene]
        if not -len(own) <= index < len(own):
            fail(f'the scene "{scene}" has {len(own)} beats, and there is no beat {index}')
        return own[index]


def place(measured):
    """Lay the takes on the timeline of the film, with the numbers that `narration()` uses in the film:
    the lead, then each take and its hold, and one gap after each scene. A scene with a start of its own,
    which a tool that lays out its own sound writes, starts there."""
    now, beats, scenes = measured["lead"], [], {}
    for scene in measured["scenes"]:
        if "start" in scene:
            now = scene["start"]
        scenes[scene["id"]] = now
        for index, take in enumerate(scene["beats"]):
            start = now
            # The same sum as narration() in the film, so that the film and the sound agree on every time.
            now += take["duration"] + take["hold"]
            beats.append(Beat(scene["id"], index, start, start + take["duration"], now, take))
        now += measured["gap"]
    return Timeline(beats, scenes, now - measured["gap"], now + measured["tail"], measured.get("intro", 0.0), measured["gap"])


def arguments(argv, usage, flags=(), values=(), words=False):
    """The folder, the words and the options of a tool. An option that the tool does not have is an error
    that names it, because a mistyped option must not run the step with its defaults."""
    if len(argv) < 2 or argv[1].startswith("-"):
        raise SystemExit(f"Usage: {usage}")
    root = Path(argv[1]).resolve()
    if not root.is_dir():
        raise SystemExit(f"{argv[1]} is not a folder. Give the folder of the film.")
    found, options, rest = [], {}, list(argv[2:])
    known = ", ".join([*flags, *(f"{name} <value>" for name in values)]) or "none"
    while rest:
        word = rest.pop(0)
        if word in flags:
            options[word] = True
        elif word in values:
            if not rest or rest[0].startswith("--"):
                fail(f"{word} needs a value")
            options[word] = rest.pop(0)
        elif word.startswith("--"):
            fail(f"unknown option {word}. The options of this step are: {known}")
        elif not words:
            fail(f'"{word}" is one word too many: this step takes the folder and no other word. Its options are: {known}')
        else:
            found.append(word)
    return root, found, options


def run(main, step, usage, flags=(), values=(), words=False):
    """Start a tool: read its arguments, check the files of the film, and run it. A mistake in a file or a
    program that fails is printed as lines that say what to do, without the stack of the tool."""
    tool = Path(sys.argv[0]).stem
    try:
        root, found, options = arguments(sys.argv, usage, flags, values, words)
        looks = os.environ.get("VIZMATIC_LOOKS")
        return main(open_film(root, step, looks.split(",") if looks else None, None if os.environ.get("VIZMATIC_FOLDER") else sys.argv[1]), found, options)
    except FilmError as error:
        raise SystemExit("\n".join(f"{tool}: {line}" for line in str(error).split("\n")))
    except subprocess.CalledProcessError as error:
        # A program whose output the tool reads keeps its message. Its last line says what went wrong.
        said = (error.stderr or "").strip().splitlines() if isinstance(error.stderr, str) else []
        raise SystemExit(f"{tool}: {error.cmd[0]} failed with exit code {error.returncode}{': ' + said[-1] if said else '. Its message is above'}")


def verdict(line, passed=True):
    """The last line of a step: what passed, what did not, and the next command. It goes to the error
    stream, so that the output of a step that prints data stays data. A check that did not pass ends the
    step with a failure, so that a script or an agent that reads the exit code does not go on."""
    sys.stdout.flush()  # What the step printed comes first, whatever the two streams are joined to.
    print(f"{Path(sys.argv[0]).stem}: {line}", file=sys.stderr, flush=True)
    if not passed:
        raise SystemExit(1)


def file_hash(path):
    with open(path, "rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def true_peak(sound):
    """The true peak of a sound, or of the sound of a movie, in dBFS (ITU-R BS.1770), or None when this FFmpeg cannot measure
    it. Every step and the build read it with this one meter, so no two of them can say another thing of one sound."""
    said = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-i", str(sound), "-map", "0:a:0", "-af", "ebur128=peak=true:framelog=verbose", "-f", "null", "-"], capture_output=True, encoding="utf-8", errors="replace").stderr
    found = re.search(r"Peak:\s*(-?[\d.]+|-inf) dBFS", said[said.rfind("Summary:"):]) if "Summary:" in said else None
    return float(found[1]) if found else None


def write_json(path, content):
    """Write a small file in one step: a reader never sees half of it."""
    part = path.with_name(f".{path.name}.{os.getpid()}")
    part.write_text(json.dumps(content) + "\n")
    os.replace(part, path)


def write_timing(path, timing):
    defect = checks.timing_defect(timing)
    if defect:
        field, reason = defect
        fail(f"{path.name}: {field}: {reason}")
    write_json(path, timing)


def on_the_beat(found, timing):
    """A new timing with the silence that the plan of the score asks for. A film with no plan keeps its timing. A plan
    with a moment that cannot be where it wants stops here, before the timing of another plan is written."""
    if found.plan is None:
        return timing
    score = tempo.align(timing, found.plan)
    if score.problems:
        fail("\n".join(f"score.json: {field}: {wrong}. {allowed}" for field, wrong, allowed in score.problems))
    return score.timing


# ── The record of a mix: what narration.wav was made from ────────────────────────────────────────

def mix_record(root):
    return root / "audio" / "mix.json"


def mix_inputs(found):
    """A short name for all that a mix is made from: the timing, the mix of film.json, and the tools that mix."""
    names = ("mix.py", "soundbed.py", "studio.py", "checks.py", "film.py", "sounds.py", "foley.py", "acoustics.py", "meter.py", "fader.py", "loudness.py")
    tools = hashlib.sha256(b"".join((Path(__file__).parent / name).read_bytes() for name in names)).hexdigest()
    path = found.root / checks.MARKS
    # A mark that moves moves its sound. A film with no effect on a mark does not read the file.
    moments = [path.read_text()] if uses_marks(found.given) and path.exists() else []
    return hashlib.sha256(json.dumps([found.timing, found.mix, tools, *moments], sort_keys=True).encode()).hexdigest()[:16]


def authored_wavs(found, read):
    """Read each distinct authored WAV once, for the mixer or its cache check: the effects, and the music."""
    wavs = {}
    for spec in [*(found.mix["effects"] or []), *([found.mix["music"]] if found.mix["music"] else [])]:
        if "wav" in spec and spec["wav"] not in wavs:
            name = spec["wav"]
            try:
                wavs[name] = read(found.root / name)
            except OSError as error:
                fail(f"film.json: cannot read mix WAV {name}: {error.strerror}. Save a WAV there, or give the path of another one in film.json")
    return wavs


def write_mix_record(found, wav_hashes=None, level=None):
    """Say beside the takes what narration.wav was made from, so that a build can leave a mix that is current. `level` is
    the level of the music, for a film that does not say it."""
    write_json(mix_record(found.root), {"inputs": mix_inputs(found), "sound": file_hash(found.root / "narration.wav"),
                                        "wavs": wav_hashes or {}, **({} if level is None else {"level": round(level, 2)})})


def mixed_level(found):
    """The level of the music in the mix that is there, for a film that does not say it, or None."""
    try:
        level = json.loads(mix_record(found.root).read_text()).get("level")
    except (OSError, ValueError, AttributeError):
        return None
    return level if checks.number(level) else None


def mix_state(found):
    """Is narration.wav the mix of this timing and of the mix that film.json asks for? Returns the answer, and why."""
    if found.plan is not None:
        composed, why = score_state(found)
        if not composed:
            return False, f"the score is not current, and is composed first: {why}"
    sound = found.root / "narration.wav"
    if not sound.exists():
        return False, "narration.wav is missing"
    try:
        record = json.loads(mix_record(found.root).read_text())
        inputs, written = record["inputs"], record["sound"]
    except (OSError, ValueError, KeyError, TypeError):
        return False, "no record says what narration.wav was made from"
    if inputs != mix_inputs(found):
        return False, "the timing or the mix of film.json changed after the last mix"
    missing = [name for name in record.get("wavs", {}) if not (found.root / name).is_file()]
    if missing:
        return False, f"{missing[0]} is missing"
    if record.get("wavs", {}) != authored_wavs(found, file_hash):
        return False, "an authored WAV changed after the last mix"
    if written != file_hash(sound):
        return False, "narration.wav is not the file that the last mix wrote"
    return True, "narration.wav is the mix of this timing and of this film.json"


# ── The mark of a score: what the WAV of mix.music was composed from ─────────────────────────────

SCORE_TOOLS = ("score.py", "compose.py", "forms.py", "harmony.py", "instruments.py", "desk.py", "tempo.py", "studio.py")
MARK = "vizmatic narrated score"


def score_inputs(found):
    """A short name for all that a score is composed from: the times of the voice, the plan, the seed, and the tools
    that compose. A new chapter title or a new cue does not change the music."""
    heard = [found.timing["lead"], found.timing["gap"], found.timing["tail"], [[scene["id"], [[take[key] for key in ("duration", "hold", "words")] for take in scene["beats"]]] for scene in found.timing["scenes"]]]
    tools = hashlib.sha256(b"".join((Path(__file__).parent / name).read_bytes() for name in SCORE_TOOLS)).hexdigest()
    # A mark of the picture that moves moves what the plan has on it.
    names, path = plan_marks(found.plan), found.root / checks.MARKS
    moved = []
    if names and path.exists():
        try:
            moved = [[[mark["name"], mark["scene"], mark["time"]] for mark in json.loads(path.read_text())["marks"] if mark["name"] in names]]
        except (ValueError, KeyError, TypeError):
            moved = [["not whole"]]
    # To keep a score is not a part of the music. The second name is for a score that is kept: it says nothing of the tools.
    plan = {key: value for key, value in found.plan.items() if key != "keep"}
    name = lambda *rows: hashlib.sha256(json.dumps(rows, sort_keys=True).encode()).hexdigest()
    return f"{name(heard, plan, found.score_seed, tools, *moved)[:16]}.{name(heard, plan, found.score_seed, *moved)[:8]}"


def write_score(path, samples, rate, inputs):
    """Write the samples of a score, stereo in 24 bits, with a comment that says what they were composed from. The mark
    is in the file, so it stays with the file in another clone. It has the hash of the samples, so a WAV that somebody
    edited is not a file of the score step any more."""
    comment = f"{MARK} {inputs} {hashlib.sha256(samples).hexdigest()[:16]}".encode() + b"\0"
    comment += b"\0" * (len(comment) % 2)
    said = b"INFOICMT" + struct.pack("<I", len(comment)) + comment
    head = b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 2, rate, rate * 6, 6, 24) + b"LIST" + struct.pack("<I", len(said)) + said + b"data" + struct.pack("<I", len(samples))
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f".{path.name}.{os.getpid()}")
    with open(part, "wb") as file:
        file.write(b"RIFF" + struct.pack("<I", len(head) + len(samples)) + head)
        file.write(samples)
    os.replace(part, path)


def score_mark(path):
    """What the score step wrote a WAV from, or None for a WAV of somebody else or one that was edited."""
    comment = sound = None
    try:
        with open(path, "rb") as file:
            if file.read(12)[8:] != b"WAVE":
                return None
            while len(head := file.read(8)) == 8:
                kind, size = head[:4], struct.unpack("<I", head[4:])[0]
                if kind == b"data":
                    digest = hashlib.sha256()
                    for at in range(0, size, 1 << 20):
                        digest.update(file.read(min(1 << 20, size - at)))
                    sound = digest.hexdigest()[:16]
                    file.seek(size % 2, 1)
                else:
                    content = file.read(size + size % 2)
                    found = content.find(b"ICMT") if kind == b"LIST" else -1
                    if found >= 0:
                        comment = content[found + 8:].split(b"\0")[0].decode("ascii", "replace")
    except OSError:
        return None
    words = (comment or "").rsplit(" ", 2)
    return words[1] if len(words) == 3 and words[0] == MARK and words[2] == sound else None


def score_kept(found):
    """Why the score of a film stays as it is, for a plan that keeps the one it has, and None for another plan. The tools
    can change, and a film that is delivered does not have to sound like them."""
    if not found.plan.get("keep"):
        return None
    mark = score_mark(found.root / found.score_wav)
    if mark is None:
        return None
    moved = mark.count(".") and mark.split(".")[1] != score_inputs(found).split(".")[1]
    return f'{found.score_wav} is kept, because score.json has "keep": true' + (". The timing or score.json changed after it, so it can be beside the words. To compose it again, take \"keep\" out of score.json" if moved else "")


def score_state(found):
    """Is the WAV of mix.music the score of this timing and of this plan? Returns the answer, and why. A WAV that the
    step did not write is the music that the author chose, so the step leaves it."""
    name = found.score_wav
    if not (found.root / name).exists():
        return False, f"{name} is missing"
    mark = score_mark(found.root / name)
    if mark is None:
        return True, f"{name} is a file of your own, so the score step leaves it as it is"
    kept = score_kept(found)
    if kept is not None:
        return True, kept
    if mark != score_inputs(found):
        return False, "the timing or score.json changed after the last score"
    return True, f"{name} is the score of this timing and of this score.json"


# ── The record of a picture: the timing that a movie was rendered with ───────────────────────────

def picture_of(movie):
    """A short name for the picture of a movie: the hash of its video packets. A new sound does not change it."""
    said = subprocess.run(["ffmpeg", "-v", "error", "-i", str(movie), "-map", "0:v:0", "-c", "copy", "-f", "md5", "-"], capture_output=True, text=True, check=True).stdout
    return said.strip().removeprefix("MD5=")


def picture_record(movie):
    return movie.with_name(f"{movie.stem}.timing.json")


def write_picture_record(movie, timing):
    """Keep with a movie the timing that its picture was rendered with. The hash of the picture ties the
    record to this movie: beside another render, the record does not count."""
    write_json(picture_record(movie), {"picture": picture_of(movie), "timing": timing})


def timeline_changes(picture, sound):
    """Where the timing of a picture and the timing of a sound differ, scene by scene. A timing with the
    same length and other scene starts is another timing: the picture and the captions follow the voice."""
    a, b = place(picture), place(sound)
    if list(a.scenes) != list(b.scenes):
        return [f"the scenes ({', '.join(a.scenes)} in the picture, {', '.join(b.scenes)} in timing.json)"]
    found = []
    for scene in a.scenes:
        if abs(a.scenes[scene] - b.scenes[scene]) > TICK:
            found.append(f"{scene} (starts at {a.scenes[scene]:.2f} s in the picture, and at {b.scenes[scene]:.2f} s in timing.json)")
            continue
        ours, theirs = [beat for beat in a.beats if beat.scene == scene], [beat for beat in b.beats if beat.scene == scene]
        if len(ours) != len(theirs):
            found.append(f"{scene} ({len(ours)} beats in the picture, {len(theirs)} in timing.json)")
            continue
        for old, new in zip(ours, theirs):
            if abs(old.start - new.start) > TICK or abs(old.voice_end - new.voice_end) > TICK:
                found.append(f"{scene}/{old.index} (from {old.start:.2f} to {old.voice_end:.2f} s in the picture, from {new.start:.2f} to {new.voice_end:.2f} s in timing.json)")
                break
            if old.take.get("say") != new.take.get("say") or old.take.get("words") != new.take.get("words"):
                found.append(f"{scene}/{old.index} (other words, or other times of its words)")
                break
            if checks.cue_record(old.take) != checks.cue_record(new.take):
                found.append(f"{scene}/{old.index} (the declared cues changed)")
                break
    if not found and abs(a.total - b.total) > TICK:
        found.append(f"the end of the film ({a.total:.2f} s in the picture, {b.total:.2f} s in timing.json)")
    return found


def picture_timing(movie):
    """The timing that the picture of a movie was rendered with, from the record that the build keeps beside
    it. Without a record that is valid for this movie file, it returns None and the reason. A record is valid
    when it is whole and has the hash of the picture that is there: a render that stopped before its record,
    or a record that was deleted, leaves a movie that nothing vouches for."""
    path = picture_record(movie)
    if not path.exists():
        return None, "has no record of the timing of its picture"
    try:
        record = json.loads(path.read_text())
        kept, rendered = record["picture"], record["timing"]
    except (OSError, ValueError, KeyError, TypeError):
        return None, f"has a record of the timing of its picture, {path.name}, that is not whole"
    if checks.timing_defect(rendered) is not None:
        return None, f"has a record of the timing of its picture, {path.name}, that is not whole"
    if kept != picture_of(movie):
        return None, f"has the record of another picture beside it, {path.name}"
    return rendered, None


def no_record(found, movie, why):
    """What a step says of a movie with no valid record. The chapters of a movie hold the starts of its scenes
    only, so they do not say that the picture fits a timing: only a full render does."""
    draft = " --draft" if movie.name.endswith("-draft.mp4") else ""
    return f"{movie.name} {why}, so nothing says which timing its picture was rendered with. Build it again, with a full render: {found.next('build')}{draft}"
