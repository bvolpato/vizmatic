# Narration tools

These tools make the sound of a narrated film and check the result. `vizmatic narrated <step> <folder>` runs them. Each one also runs by itself with `uv run <tool>.py <folder>`, and declares its dependencies in its header. The guide is `docs/guides/narrated-films.md`.

| Tool | Step | What it does |
|---|---|---|
| `verify.py` | before every step | Checks `film.json`, `script.json`, `score.json`, and the timing against them. Prints one line for each problem: the file, the field, what is wrong, and what to do. For a build, it also says if the voice, the score and the mix are current, and why. |
| `voice.py` | `voice` | Speaks `script.json` with Kokoro on this machine. Writes one WAV for each beat under `audio/`, and `timing.json` with the time of each word and a fingerprint of what the voice was made from. A take that a run left empty is made again. |
| `draft.py` | `draft` | Writes a timing with estimated times and no sound, for a look at the scenes without the voice model. Beside a measured timing, it writes `timing.draft.json` and leaves `timing.json`. |
| `score.py` | `score` | Composes the score of `score.json`. It puts the moments of the plan on the beat, prints how far each one moved, and writes `audio/score.wav`, or the WAV that `mix.music` names. A comment in the WAV says what it was composed from. |
| `mix.py` | `mix` | Lays the takes on the timeline, adds the pad of `soundbed.py` or the score of the film, and the selected effects or legacy chimes, and writes `narration.wav`. It writes `audio/mix.json`, which says what the mix was made from. |
| `beats.py` | `beats` | Prints where each beat starts and ends, or the spoken words of a scene with their times. |
| `transcribe.py` | `transcribe` | Transcribes each take with `faster-whisper` and shows the words that differ from the script. |
| `record.py` | a step of `build` | Writes `<name>.timing.json` beside a rendered movie: the timing that its picture was rendered with, and the hash of the picture. |
| `sync.py` | `sync` | Compares the timing of the picture of a movie with `timing.json`, scene by scene. Then it transcribes the sound of the movie and compares it with the timeline. |
| `lag.py` | `lag` | Finds the lag of each take in the rendered movie, to a sample. Run `sync.py` first. |
| `probe.py` | `probe` | Prints the streams, the chapters, the caption count and the hash of a movie, and if its picture was rendered with the timing of the folder. |
| `resound.py` | `resound` | Puts a new `narration.wav` into a rendered movie without a new render of the picture. |

`checks.py` holds the checks of the files, in one place. Its `SOUND_EFFECTS` metadata shares the names, descriptions, durations, and default gains without audio dependencies. `film.py` holds what the tools share: the checked film, the place of each beat on the timeline, the records of a mix and of a picture, and how a tool reads its options. `soundbed.py` makes the pad and the named effects. `studio.py` makes room for a voice in a score, and polishes a voice. The score step has five modules: `tempo.py` puts words on the beat, `harmony.py` reads chords and leads voices, `compose.py` writes the notes, `instruments.py` plays them, and `desk.py` mixes them. The first three have no dependency, so the checks use them.

- Every tool checks the files of the film before it does anything, so a mistake in a file is one line and never a stack. This holds for a `timing.json` that was changed by hand too.
- A tool refuses an option that it does not have.
- A tool ends with one line on the error stream: what passed, what did not, and the next command. A check that did not pass ends the tool with a failure.
- A step that reads the timing stops when the script changed after the voice was made. It names the beats that changed and the command to run.
- No tool writes outside the folder of the film. A scene id has letters, digits and hyphens. `resound` and `record` refuse a movie outside the folder.

## What keeps a delivered movie safe

The picture and the captions of a movie follow the voice. A sound of another timing in the same picture is a movie that is out of step, and no still shows it. So:

- The build keeps the timing of a picture beside its movie, as `<name>.timing.json`. The record has the hash of the video packets, so it does not count beside another render.
- `resound` puts a sound into a movie only when three things hold. `narration.wav` is the mix of the timing that `timing.json` holds now. The picture was rendered with that timing: the step compares the two scene by scene, so a timing with the same length and other scene starts is refused. And the new movie has every stream, the length, the chapters and the picture of the old one.
- A movie with no record that is valid for its picture is refused by `resound`, `sync` and `probe`, which say to build it again. A record is valid when it is whole and has the hash of the picture that is there. The chapters of a movie hold the starts of its scenes only, so they are no proof.
- The build deletes the old record before it renders, and `record` writes the new one after the render, with the hash of `timing.json` as it was before the render. So a build that stops at any point leaves a movie with no record.
- Each run of `resound` writes a file of its own beside the movie. One rename puts the checked file in the place of the old one. Two runs at once, such as one for the draft and one for the delivered movie, never write to one file.
- `sync` and `probe` fail on a movie whose picture was rendered with another timing, before any transcript.

## The voice stays on this machine

No text of the script and no sound leaves this machine. The voice model and the transcription model come from huggingface.co: a run that makes a take or a transcript asks that site for the model files, and downloads them the first time. Once they are on the disk, `HF_HUB_OFFLINE=1` stops every request. A voice run that makes no new take does not load the model.

## The two names of the first silence

In `script.json`, `timeline.pause` is the silence between the title card and the first word. In `timing.json`, `lead` is the time of the first word: the title card and the pause after it. The film and the sound mix both count from the start of the movie, so they read `lead`.

## The sound levels

- The pad stays about 21 dB below the voice while the voice speaks. `under` sets this, and its default is -22.
- The pad rises to 15 dB below the voice only in a pause longer than about 1 second. `pause` sets this.
- The pad rises to 10 dB below the voice under a title card and after the last word. `card` sets this. Each rise is one entry of `swells`.
- The pad has no loop. The chord changes where a beat of the narration starts, a seeded random walk picks each chord from nine, and each scene has its own texture. `seed` picks the walk. Without a seed, the name of the film picks it, so two films do not share their chords.
- An agent cannot hear the mix. `mix.py` prints the levels, and writes the voice alone, the pad alone and the mix before the loudness pass under `stills/`. Check the pitch of the pad in `stills/bed-only.wav`.

## The mix in film.json

```json
{
  "output": "Toto-Forecasting-a-Metric-It-Has-Never-Seen",
  "voice": { "name": "af_heart", "speed": 1.12 },
  "mix": {
    "seed": 23,
    "levels": { "under": -22, "pause": -15, "card": -10 },
    "swells": [
      { "scene": "hook", "beat": 6, "edge": "end", "offset": 1.0, "width": 2.0 },
      { "at": -3.4, "width": 2.6, "db": -9 }
    ],
    "chimes": [
      { "at": 0.15, "gain": 0.075 },
      { "scene": "hook", "beat": 6, "offset": 0.2 },
      { "scene": "close", "beat": -1, "edge": "end", "offset": 0.2, "gain": 0.1, "full": true }
    ]
  }
}
```

The `voice` and `mix` settings have defaults, so a film can leave them out. Without `swells`, the pad rises under the title card, and again a quarter of a second after the last word. When `effects` is omitted, `chimes` keeps its legacy behavior: an explicit list selects the bells, and `[]` removes them. With neither key, a bell rings on the title card when there is one, and a fuller chord rings after the last word.

A swell, a chime, and an effect each name a time in one of three ways:

- `"at": 12.5` is a time in the film, in seconds. A negative value counts from the end of the film.
- `"intro": 0.5` is a share of the title card: 0.5 is its middle.
- `"scene": "hook", "beat": 6` is a beat. `scene` is an id, or a place in the film such as `0` and `-1`. `beat` counts from 0, and from the end when it is negative. The time is the start of the beat, the end of its voice with `"edge": "end"`, or the start of a spoken word with `"word": "Project"`. With `"last": true`, it is the last time that the beat says the word.

`"offset"` moves the time, in seconds.

A swell also takes `width` (seconds, 2.0 by default), `db` (the level at its top, below the voice, `card` by default), and `after` (a time: the swell is silent before it, so that it does not start under the last words).

A chime also takes `gain` (0.11 by default), `notes` (three frequencies in hertz), `full` (a second, lower bell, for the last card), and `until` (a time: the bell fades over half a second and is silent from then on). A legacy chime needs at least one second between its start and `until`. Use `until` when a name follows a chime: a transcript of one film heard a name wrong with a bell under it.

### Music

`mix.music` plays a score of the film in place of the pad. With it, the mix has no `seed`, `levels` or `swells`, and no bell that `chimes` or `effects` does not name.

| Key | What it is | Default |
|---|---|---|
| `wav` | A mono or stereo WAV, as a path relative to `film.json`. It starts with the film. | none |
| `level` | The level of the score, in decibels below the voice. | -13 |
| `carve` | Decibels that the score gives up in the band of the voice, in the middle of the image, while the voice speaks. | 9 |
| `duck` | Decibels that the whole score gives up while the voice speaks. | 1.5 |
| `attack` | Seconds in which the score makes room before a word, when it has come back all the way. | 2 |
| `release` | Seconds in which the score comes back all the way after a phrase. | 3 |
| `minPause` | Seconds of silence. In a shorter pause the score does not come back. In a pause of two times this, it comes back all the way. | 2.5 |

`studio.py` does this work. The band of the voice is from 220 to 5200 hertz. The bass and the air of the score, and its sides, give up `duck` only, so a listener does not hear a fader that moves.

A pause is the silence that a listener hears, from the last sound of one word to the first sound of the next. The voice engine leaves about 0.75 seconds of silence in a take, so a beat with `"hold": 1` in `script.json` has a pause of about 1.8 seconds. In a pause that is shorter than `minPause`, the score does not move. In a longer one it comes back in proportion: with the defaults, by 2 dB in 3 seconds, 4 dB in 3.5 seconds, 6 dB in 4 seconds, and all of the 10.5 dB in a little more than 5 seconds. When a pause has less time than `release` and `attack` together, the move is smaller, and it is not faster. The score moves one time only before the first word and after the last one, so that silence counts as a pause of two times its length.

The middle and the sides of a score are the sum and the difference of its two channels. A sound that plays at the left only is in both. While the voice speaks, `carve` takes it from the middle only. With the defaults, it is then 3 dB quieter at the left, and a part of it plays at the right, out of phase and 7 dB below the left. Use `"carve": 0` and a larger `duck` for such a score.

No step needs the WAV before the mix, so a score can be composed to `timing.json`. When the lengths of the score and of the film differ by more than 0.25 seconds, `mix.py` prints both. A longer score fades out over the last 2 seconds of the film.

The levels are averages over the parts of the score that sound. `mix.py` prints the levels in the band of the voice, and each beat where the score is less than 18 dB below the voice there. Its last line names the beat where the score is nearest. It says so when the score is less than 18 dB below the voice in that band on average, or less than 10 dB in one beat. The loudness pass uses one gain and a limiter, so it does not change the difference between two scenes.

### A score that the step composes

`score.json` is the plan of a score. The guide has its keys, the moods and the sounds. This is how the step works:

- **The beat.** The author owns the holds of `script.json`, and no tool writes that file. `tempo.align` starts from them, adds silence before a take until its moment is on the grid, and returns a new timing. The silence is the `wait` of a hold, or of the lead, in `timing.json`. `hold` includes it, so the film and the mix read the timing as before. The voice step, the draft step and the score step call the same function, so each of them gives the same timing, and a second run is the same file. `checks.changes` takes the `wait` out before it compares a hold with the script. `checks.beat_state` compares the silence of the timing with the silence that the plan asks for now, and a step that reads the timing stops when the two differ.
- **The notes.** `compose.py` makes notes and no sound. A part draws its chances from the seed, its section and its name, so a change of one section does not change the chances of the others. The voices of a pad go on from the section before, so its chords can move. The tune of the film is one of a few, chosen by the seed, and it is written as steps on a chord, so it fits each progression.
- **The sound.** A sound that stays is a group of players with pitches that drift. A sound that dies away has several takes. Its samples depend on its name, its note and the seed, and not on what was made before. `np.random.RandomState` keeps its numbers in each version of numpy. The last bit of a sample can differ between two machines, because their sines do.
- **The desk.** A section is played by itself. `desk.CHANNELS` has the filter, the equalizer, the width and the sends of each part, and its level beside the other parts. The parts that stay are measured and set to that level. A drum has a fixed gain. Then the section gets its loudness, from -26 LUFS at energy 0 to -12.5 at energy 1, before the whole score is set to its peak. `desk.correction` moves the balance of a section a part of the way to the balance of a record, by 4 dB at most.
- **The mark.** The WAV has a RIFF comment: a name for the times of the voice, the plan, the seed and the tools, and the hash of the samples. It stays with the file in another clone. A WAV with no mark, or whose samples changed, is music that the author chose. The step leaves it, and `film.score_state` calls it current.
- **The level.** A composed score with no `mix.music.level` gets the level at which the voice is clear by 1 dB more than `mix.py` asks for: 18 dB on average and 10 dB in the nearest beat, in the band of the voice.
- **The memory.** A score takes about 1.6 GB for 5 minutes of film, and 6 GB for one scene of 15 minutes. The parts of a section are summed as they are made.

To hear one part, or to change a level, edit `desk.CHANNELS` and compose again. A change of a tool makes each score stale.

### The voice and the loudness

`"polish": true` gives the voice the chain of a studio: less rumble and mud, more presence and air, a tamed "s", an even level, and a small room. The level and the time of the voice stay. It works with the pad and with a score.

`"loudness"` is the loudness of the mix in LUFS. The default is -16. Use -14 for a copy that goes to a video site. With a score, the mix is measured after the limiter and corrected one time. When it is more than 0.5 LU from the loudness, the step says so.

### Sound effects

Each entry in `mix.effects` takes one source and one time anchor. Use `sound` for a catalog name or `wav` for a local mono WAV. The mixer adds the effects in the given order.

```json
{
  "mix": {
    "effects": [
      { "wav": "assets/clock.wav", "scene": "hook", "beat": 0, "edge": "end" },
      { "sound": "slide", "scene": "hook", "beat": 6, "offset": 0.2, "until": { "scene": "hook", "beat": 6, "offset": 0.35 } },
      { "sound": "latch", "scene": "close", "beat": 0 },
      { "sound": "resolve", "scene": "close", "beat": -1, "edge": "end", "offset": 0.2, "gain": 0.04 }
    ]
  }
}
```

`"effects": []` mixes only the voice and the pad. Named effects are an explicit author choice and are never added automatically. A mix cannot contain both `chimes` and `effects`, even when either list is empty.

Keep authored WAVs with the film source, outside `audio/`, `dist/`, `stills/` and `node_modules/`. Paths are relative to `film.json`. The mixer resamples each WAV to 48 kHz and applies a positive `gain` multiplier (default 1) to its recorded level. It mixes the clip with the voice and pad using the same channel balance and final loudness pass as catalog effects. Editing the WAV rebuilds the mix on the next build.

| `sound` | Description | Duration (seconds) | Default `gain` |
|---|---|---|---|
| `tap` | A short wooden tap. | 0.14 | 0.045 |
| `slide` | A soft brush that sweeps into motion. | 0.32 | 0.035 |
| `latch` | A two-part mechanical catch. | 0.26 | 0.05 |
| `resolve` | A rounded two-note resolution with a short tail. | 0.76 | 0.045 |
| `bell` | The original soft three-note bell. | 5.0 | 0.05 |

These defaults keep the effects quiet under speech. Each effect can override its own level with a positive `gain`. `soundbed.sound_effect(name, rate)` returns mono `float32` samples with an absolute peak of 1, before the mixer applies the gain.

Use `"sound": "bell"` to combine the original bell shape with other named effects in the same list. Its named gain applies to a normalized clip. The legacy `chimes` path keeps its original samples and gain through `soundbed.bell_samples(t, notes, gain)`.

Each effect can also give an `until` anchor using the same time fields as its start. The start must be inside the film, and `until` must be after the start. Short cutoffs are allowed. Named effects have no one-second minimum. Each effect's gain and cutoff apply only to that clip, including when effects overlap. At `until` or the end of the film, the mixer clips the sound if needed and fades its final samples over up to 20 ms.
