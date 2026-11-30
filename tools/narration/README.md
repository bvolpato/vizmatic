# Narration tools

These tools make the sound of a narrated film and check the result. `vizmatic narrated <step> <folder>` runs them. Each one also runs by itself with `uv run <tool>.py <folder>`, and declares its dependencies in its header. The guide is `docs/guides/narrated-films.md`.

| Tool | Step | What it does |
|---|---|---|
| `verify.py` | before every step | Checks `film.json`, `script.json`, `score.json`, and the timing against them. Prints one line for each problem: the file, the field, what is wrong, and what to do. For a build, it also says if the voice, the score and the mix are current, and why. |
| `voice.py` | `voice` | Speaks `script.json` with Kokoro on this machine. Writes one WAV for each beat under `audio/`, and `timing.json` with the time of each word and a fingerprint of what the voice was made from. A take that a run left empty is made again. |
| `draft.py` | `draft` | Writes a timing with estimated times and no sound, for a look at the scenes without the voice model. Beside a measured timing, it writes `timing.draft.json` and leaves `timing.json`. |
| `score.py` | `score` | Composes the score of `score.json`. It puts the moments of the plan on the beat, prints how far each one moved, and writes `audio/score.wav`, or the WAV that `mix.music` names. A comment in the WAV says what it was composed from. |
| (the command line) | `marks` | Compiles the film and writes the marks of the scenes, from `c.mark`, to `audio/marks.json`. The mix reads it when an effect is on a mark, and the score when the plan names one. |
| `mix.py` | `mix` | Lays the takes on the timeline, adds the pad of `soundbed.py` or the score of the film, and the selected effects or legacy chimes, and writes `narration.wav`. It writes `audio/mix.json`, which says what the mix was made from, and prints the report of `loudness.py`. `--json` prints it as data. |
| `loudness.py` | `loudness` | Measures `narration.wav`, or with `--movie` the sound of a movie after its codec: the loudness, the true peak, and for each scene the voice, the music under it, the nearest beat and the loudest effect. It says what to change, and fails when something is outside `mix.target`. |
| `beats.py` | `beats` | Prints where each beat starts and ends, or the spoken words of a scene with their times. |
| `transcribe.py` | `transcribe` | Transcribes each take with `faster-whisper` and shows the words that differ from the script. |
| `record.py` | a step of `build` | Writes `<name>.timing.json` beside a rendered movie: the timing that its picture was rendered with, and the hash of the picture. |
| `sync.py` | `sync` | Compares the timing of the picture of a movie with `timing.json`, scene by scene. Then it transcribes the sound of the movie and compares it with the timeline. |
| `lag.py` | `lag` | Finds the lag of each take in the rendered movie, to a sample. Run `sync.py` first. |
| `probe.py` | `probe` | Prints the streams, the chapters, the caption count and the hash of a movie, and if its picture was rendered with the timing of the folder. |
| `resound.py` | `resound` | Puts a new `narration.wav` into a rendered movie without a new render of the picture. |

`checks.py` holds the checks of the files, in one place. Its `SOUND_EFFECTS` metadata shares the names, descriptions, durations, and default gains without audio dependencies. `film.py` holds what the tools share: the checked film, the place of each beat on the timeline, the records of a mix and of a picture, and how a tool reads its options. `soundbed.py` makes the pad and the first five effects. `foley.py` makes the others, from `acoustics.py`, which has modes, noise that moves, many small events, and the room. `sounds.py` lays them on the timeline, with their length, their place and their distance, and makes room in the beds for the voice. `soundsheet.py` writes the page of `vizmatic sounds sheet`. `studio.py` makes room for a voice in a score, and polishes a voice. `meter.py` is the meter (ITU-R BS.1770). `fader.py` finds the levels of `"level": "auto"`. The score step has six modules: `tempo.py` puts words on the beat, `harmony.py` reads chords and leads voices, `forms.py` gives each section its shape and its breaths, and keeps its rests, its stops and its hits, `compose.py` writes the notes, `instruments.py` plays them, and `desk.py` mixes them. The first three and `compose.py` have no dependency. The checks use `tempo.py` and `harmony.py`.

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
- An agent cannot hear the mix. `mix.py` prints how loud it is, and writes the voice, the pad and the effects alone, and the mix before the loudness pass, under `stills/`. Check the pitch of the pad in `stills/bed-only.wav`.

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
| `level` | The level of the score, in decibels below the voice. `"auto"` finds the one that brings each scene inside `mix.target`. | -13 |
| `carve` | Decibels that the score gives up in the band of the voice, in the middle of the image, while the voice speaks. | 9 |
| `duck` | Decibels that the whole score gives up while the voice speaks. | 1.5 |
| `attack` | Seconds in which the score makes room before a word, when it has come back all the way. | 2 |
| `release` | Seconds in which the score comes back all the way after a phrase. | 3 |
| `minPause` | Seconds of silence. In a shorter pause the score does not come back. In a pause of two times this, it comes back all the way. | 2.5 |

`studio.py` does this work. The band of the voice is from 220 to 5200 hertz. The bass and the air of the score, and its sides, give up `duck` only, so a listener does not hear a fader that moves.

A pause is the silence that a listener hears, from the last sound of one word to the first sound of the next. The voice engine leaves about 0.75 seconds of silence in a take, so a beat with `"hold": 1` in `script.json` has a pause of about 1.8 seconds. In a pause that is shorter than `minPause`, the score does not move. In a longer one it comes back in proportion: with the defaults, by 2 dB in 3 seconds, 4 dB in 3.5 seconds, 6 dB in 4 seconds, and all of the 10.5 dB in a little more than 5 seconds. When a pause has less time than `release` and `attack` together, the move is smaller, and it is not faster. The score moves one time only before the first word and after the last one, so that silence counts as a pause of two times its length.

The middle and the sides of a score are the sum and the difference of its two channels. A sound that plays at the left only is in both. While the voice speaks, `carve` takes it from the middle only. With the defaults, it is then 3 dB quieter at the left, and a part of it plays at the right, out of phase and 7 dB below the left. Use `"carve": 0` and a larger `duck` for such a score.

No step needs the WAV before the mix, so a score can be composed to `timing.json`. When the lengths of the score and of the film differ by more than 0.25 seconds, `mix.py` prints both. A longer score fades out over the last 2 seconds of the film.

The levels are averages over the parts of the score that sound. The loudness pass uses one gain and a limiter, so it does not change the difference between two scenes.

With `"level": "auto"`, `fader.py` measures the score at a level of 0 under each scene. It takes the level with the smallest sum of two distances over the scenes: how far each is from the middle of the target, and two times how far it is outside. A sum of distances follows the scenes that most are like, so one quiet scene does not move the others. A scene that is still outside gets a move beside it, to 0.3 LU inside the limit and 6 dB at most. A move is a raised cosine over two seconds for each decibel and 4 seconds or more, with its middle in the pause between the two scenes. Two moves beside a short scene get longer until their sum is not faster than 1 dB in a second. The levels are found in some turns, because a move takes a part of the words at its sides. A scene with no music is on the way from one scene to the next.

The loudest 3 seconds of the score stay in their scene, when they lead the other scenes by 0.3 dB or more. A scene that would get louder than they are goes down, as far as the target allows. When that is not enough, the scene of the moment goes less far down, and then the other scene less far up. At the level of the author nothing moves, so there is always an answer, and the mix says when a scene is outside for it.

### A score that the step composes

`score.json` is the plan of a score. The guide has its keys, the moods and the sounds. This is how the step works:

- **The beat.** The author owns the holds of `script.json`, and no tool writes that file. `tempo.align` starts from them, adds silence before a take until its moment is on the grid, and returns a new timing. The silence is the `wait` of a hold, or of the lead, in `timing.json`. `hold` includes it, so the film and the mix read the timing as before. The voice step, the draft step and the score step call the same function, so each of them gives the same timing, and a second run is the same file. `checks.changes` takes the `wait` out before it compares a hold with the script. `checks.beat_state` compares the silence of the timing with the silence that the plan asks for now, and a step that reads the timing stops when the two differ.
- **The notes.** `compose.py` makes notes and no sound. A part draws its chances from the seed, its section and its name, so a change of one section does not change the chances of the others. The voices of a pad go on from the section before, so its chords can move. The tune of the film is one of a few, chosen by the seed, and it is written as steps on a chord, so it fits each progression.
- **The sound.** A sound that stays is a group of players with pitches that drift. A sound that dies away has several takes. Its samples depend on its name, its note and the seed, and not on what was made before. `np.random.RandomState` keeps its numbers in each version of numpy. The last bit of a sample can differ between two machines, because their sines do.
- **The desk.** A section is played by itself. `desk.CHANNELS` has the filter, the equalizer, the width and the sends of each part, and its level beside the other parts. The parts that stay are measured and set to that level. A drum has a fixed gain, and the kit is pressed and put back under itself. Then the section gets its loudness, from -32.5 LUFS at energy 0 to -11 at energy 1, what `desk.NEAR` adds to a tense mood, and the shape of `forms.py`, before the whole score is set to its peak. `desk.correction` moves the balance of a section a part of the way to the balance of a record, by 4 dB at most. A stop shuts the music by 60 dB in a twentieth of a second, and its reverb by 30 dB in three tenths. Before an impact, `forms.hush` takes 10 dB from both for about two seconds, and from the riser.
- **The breaths.** `compose.sentences` finds the ends of the sentences: the times of a voice have no punctuation, so it counts the words of the text. `forms.breaths` steps back at some of them, by 5 dB at most.
- **The mark.** The WAV has a RIFF comment: a name for the times of the voice, the plan, the seed and the tools, a second name for all of that without the tools, and the hash of the samples. The second name tells a plan with `"keep": true` if its WAV is of this timing. The mark stays with the file in another clone. A WAV with no mark, or whose samples changed, is music that the author chose. The step leaves it, and `film.score_state` calls it current.
- **The level.** A composed score with no `mix.music.level` gets the level at which it is 18.5 dB under the voice on average and 10.5 dB in the nearest beat, in the band of the voice (300 to 4000 hertz). That is quieter than `mix.target` in most films, and it stays so that a film keeps its sound. `"level": "auto"` follows the target.
- **The memory.** A score takes about 1.6 GB for 5 minutes of film, and 6 GB for one scene of 15 minutes. The parts of a section are summed as they are made.

To hear one part, or to change a level, edit `desk.CHANNELS` and compose again. A change of a tool makes each score stale, beside one whose plan has `"keep": true`.

### The voice and the loudness

`"polish": true` gives the voice the chain of a studio: less rumble and mud, more presence and air, a tamed "s", an even level, and a small room. The level and the time of the voice stay. It works with the pad and with a score.

`"loudness"` is the loudness of the mix in LUFS. The default is -16. Use -14 for a copy that goes to a video site. With a score, the mix is measured after the limiter and corrected one time.

### The target

`"target"` is what the mix is measured against. Each key is optional.

| Key | What it is | Default |
|---|---|---|
| `under` | How far the music of a scene may be under the voice, in LU: the nearest and the farthest. A pad is judged by the nearest only, until the film gives this key. | [8, 12] |
| `loudness` | The loudness of the film in LUFS. The mix is made at it when `mix.loudness` does not say another. | `mix.loudness`, or -16 |
| `peak` | The highest true peak in dBFS, of `narration.wav` and of the movie after its codec. With this key, the limiter of the mix is set again until it holds, and the build and `resound` take from the sound what the codec adds, 0.5 dB at most. Without it, they say what they measure and change nothing. | -1.5 |

`meter.py` is the meter of ITU-R BS.1770: the weighting, the sum of the channels, blocks of 400 ms, the gate at -70 LUFS and the one 10 LU under the rest. A track of one channel is measured as it plays, at both sides. Over a scene, the meter reads the samples of the words of `timing.json`, weighted before they are cut, so the voice and the music have the same samples. Music that is more than 30 LU under the voice is no music. Each scene has the gain that the loudness pass gave it, so the table says how loud a part is in the film. Every step and the build read the true peak with the `ebur128` filter of FFmpeg, so no two of them say another thing of one sound.

A scene is outside when it is 0.05 LU over a limit, and the loudness when it is 0.5 LU off. A beat is covered when all that plays under its words, the music and the effects and the beds together, is nearer than the near limit less 5 LU. With less than one second of words, it must be louder than the voice. In 13 delivered films that is 7 beats of 466, six of them for an effect. A transcript has a wrong word in one of them, and in none of the 59 with the nearest music. There is no check of the band of the voice. In the 439 beats of 13 delivered films, the music is 6.3 dB or more under the voice in that band, and the figure there is never more than 3.2 dB smaller than the one of the meter. So the near limit of `under` protects the words.

`mix.py --json` and `loudness.py --json` print one object. A number that is not there is null.

| Key | What it is |
|---|---|
| `sound` | `narration.wav`, or the name of the movie. |
| `target` | `under` (a far limit of null is a pad that is only held off the voice), `loudness` and `peak`. |
| `loudness`, `peak` | The film in LUFS, and its true peak in dBFS. |
| `under` | How far the music is under the voice over all the words, in LU. |
| `scenes` | The scenes, with the one that is the farthest outside first: `scene`, `start`, `voice` and `music` in LUFS, `under`, `all` (the music and the effects together), `change` (what the music must change by, in LU, and 0 is inside), `nearest` (`beat`, `under`), `effects` (`loudness`, `at`), and `covered` (a list of `beat`, `all`, `change` and `louder`). |
| `advice` | The sentences of the last line. An empty list is a film inside its target. |
| `notes` | What the reader must know of the sound that was measured: that it is not the mix of now, or that a movie has another sound than `narration.wav`, so its scenes are not measured. |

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

The first five sounds are mono, and their gain is their peak:

| `sound` | Description | Duration (seconds) | Default `gain` |
|---|---|---|---|
| `tap` | A short wooden tap. | 0.14 | 0.045 |
| `slide` | A soft brush that sweeps into motion. | 0.32 | 0.035 |
| `latch` | A two-part mechanical catch. | 0.26 | 0.05 |
| `resolve` | A rounded two-note resolution with a short tail. | 0.76 | 0.045 |
| `bell` | The original soft three-note bell. | 5.0 | 0.05 |

These defaults keep the five quiet under speech. Each effect can override its own level with a positive `gain`. `soundbed.sound_effect(name, rate)` returns mono `float32` samples with an absolute peak of 1, before the mixer applies the gain.

Use `"sound": "bell"` to combine the original bell shape with other named effects in the same list. Its named gain applies to a normalized clip. The legacy `chimes` path keeps its original samples and gain through `soundbed.bell_samples(t, notes, gain)`.

Each effect can also give an `until` anchor using the same time fields as its start. The start must be inside the film, and `until` must be after the start. Short cutoffs are allowed. Named effects have no one-second minimum. Each effect's gain and cutoff apply only to that clip, including when effects overlap. At `until` or the end of the film, the mixer clips the sound if needed and fades its final samples over up to 20 ms.

#### The sounds of foley.py

| `sound` | What it is | Length | Kind | Materials | Its moment |
|---|---|---|---|---|---|
| `whoosh` | Air around a thing that moves past. | 0.8 s, or yours | air |  | fastest |
| `flyby` | A thing that goes by from left to right, with its change of pitch. | 1.6 s, or yours | air |  | nearest |
| `cloth` | Cloth that moves: a sleeve, a curtain, a flag. | 0.8 s, or yours | touch |  | its start |
| `wind` | Wind with gusts and a howl. | stays | place |  | its start |
| `impact` | A blow in a large space. Felt is soft, stone breaks, wood splits, and metal rings. | 4.5 s | blow | stone, felt, wood, metal, glass | its start |
| `sub` | One deep hit that is felt more than heard. | 1.9 s | blow |  | its start |
| `boom` | A large, far explosion that rolls away. | 6 s | blow |  | its start |
| `bass-drop` | A tone that falls under everything. | 2.3 s | blow |  | its start |
| `riser` | Air and tones that rise, and stop. | 2.4 s, or yours | air |  | end |
| `reverse` | A cymbal and a chord that come backward. | 1.6 s, or yours | air |  | end |
| `click` | A mouse button, down and up. | 0.22 s | touch |  | its start |
| `switch` | A light switch that snaps. | 0.3 s | touch |  | snap |
| `button` | A large button of a machine, down and back. | 0.42 s | touch |  | its start |
| `keyboard` | A key of a keyboard. A longer one is a person who types. | 0.2 s, or yours | touch |  | its start |
| `typewriter` | A typewriter. A longer one is a person who types. | 0.28 s, or yours | touch |  | its start |
| `shutter` | A camera takes a picture. | 0.5 s | touch |  | its start |
| `projector` | A film projector: its claw, its motor and its fan. | stays | place |  | its start |
| `tape` | A tape machine that starts, and runs with its hiss. | stays | touch |  | its start |
| `paper-slide` | A sheet that slides on a table. | 0.5 s, or yours | touch |  | its start |
| `page` | A page that turns. | 0.8 s, or yours | touch |  | turn |
| `tear` | Paper that is torn. | 0.7 s, or yours | touch |  | its start |
| `crumple` | Paper that is crushed in a hand. | 1.1 s, or yours | touch |  | its start |
| `pen` | A pen that writes on paper. | 1.2 s, or yours | touch |  | its start |
| `chalk` | Chalk that writes on a board. | 1.4 s, or yours | touch |  | its start |
| `coin` | A coin that falls, bounces and spins down. | 1.75 s | hit | wood, stone, glass, metal, felt | its start |
| `die` | One die that lands and settles. | 0.75 s | hit | wood, felt, stone, glass, metal | its start |
| `dice` | Two dice that roll for a time, and come to rest at the end of it. | 1.5 s, or yours | hit | wood, felt, stone, glass, metal | its start |
| `card` | A card that is flipped. | 0.38 s | touch |  | snap |
| `knock` | Knuckles on a door, three times. A longer one is more knocks. | 0.62 s, or yours | hit | wood, metal, glass, stone | its start |
| `clank` | Iron that falls on iron, and rattles until it lies still. | 4 s | hit |  | its start |
| `glass-ting` | The ting of a glass. | 3.6 s | hit |  | its start |
| `glass-break` | Glass that breaks, and its pieces that fall. | 1.5 s | hit |  | its start |
| `stone-slide` | A heavy block of stone that slides and stops. | 1.8 s, or yours | hit |  | its start |
| `gears` | Wheels with teeth that turn. | stays | place |  | its start |
| `ratchet` | A ratchet that turns, fast in the middle. | 1.1 s, or yours | touch |  | its start |
| `lock` | A key goes in and turns, and the bolt moves. | 1.25 s | hit |  | bolt |
| `door-open` | A latch, and a door that creaks open. | 2 s | hit | wood, metal | latch |
| `door-close` | A door that falls shut. A size of 2 is a heavy one. | 1.6 s | hit | wood, metal | slam |
| `drawer` | A drawer that slides out to its stop. | 0.9 s, or yours | hit | wood, metal | its start |
| `steps` | Steps of a person. | 2.2 s, or yours | hit | wood, stone, snow | its start |
| `drip` | A drop that falls in water. A longer one drips. | 0.5 s, or yours | touch |  | its start |
| `pour` | Water that fills a glass, with the tone that goes up. | 2.4 s, or yours | hit |  | its start |
| `splash` | A thing that falls in water. | 1.9 s | hit |  | its start |
| `waves` | The sea on a beach. | stays | place |  | its start |
| `river` | A small river over stones. | stays | place |  | its start |
| `rain` | Rain. A size of 2 is heavy rain. | stays | place |  | its start |
| `fire` | A wood fire that crackles. | stays | place |  | its start |
| `heartbeat` | A heart, at 66 beats in one minute. | 3.2 s, or yours | hit |  | its start |
| `breath` | One breath, in and out. | 3 s, or yours | touch |  | its start |
| `crowd` | A room full of people who talk. No word can be heard. | stays | place |  | its start |
| `station-bell` | The bell on the platform of a station. | 5 s, or yours | tone |  | its start |
| `train` | A train that goes by from left to right. | 8 s, or yours | air |  | nearest |
| `engine` | A motor that runs. | stays | place |  | its start |
| `servers` | A room of machines: fans, air and a disk now and then. | stays | place |  | its start |
| `buzz` | The hum of electricity through something loose. | stays | touch |  | its start |
| `spark` | Electric sparks. | 0.8 s, or yours | hit |  | its start |
| `data` | Short tones of a machine that counts. | 1 s, or yours | touch |  | its start |
| `radio` | A radio between two stations. | stays | touch |  | its start |
| `radar` | A ping of a radar, with its sweep. | 1.4 s, or yours | tone |  | its start |
| `sonar` | A ping under water, and what the sea gives back. | 4.4 s, or yours | tone |  | its start |
| `clock` | A clock that ticks, two times in one second. | 2.1 s, or yours | touch |  | its start |
| `alarm` | An alarm with two tones. | 1.5 s, or yours | tone |  | its start |
| `success` | Three warm notes that go up. | 2 s | tone |  | its start |
| `failure` | Two dark notes that go down. | 1.5 s | tone |  | its start |
| `shimmer` | Many small lights: high bells and air. | 2.6 s, or yours | tone |  | its start |

A sound that stays plays for `seconds`, or to its `until`. With neither, it plays for some seconds.

Each sound has the loudness of the voice where it is loudest, and then the level of its kind: `blow` +1 dB, `hit` -5 dB, `air` -8 dB, `tone` -9 dB, `touch` -11 dB, `place` -15 dB. A bed is at -20 dB, before it makes room for the voice. The loudness is of the loudest 200 ms, or 400 ms for a sound that stays, with the weighting of BS.1770. A peak is 14 dB over it at most. `"level"` adds decibels, and `"gain"` takes the place of `"level"` as a factor.

| Key | What it is | Default |
|---|---|---|
| `mark` | A mark of the picture, in place of `at`, `intro` or a beat. `scene` beside it keeps to one scene, and `offset` moves it. | none |
| `seconds` | The length of a sound that is not a hit. `until` sets it too. | its own |
| `size`, `speed` | From 0.25 to 4. | 1 |
| `pitch` | From -24 to 24 half steps. | 0 |
| `material` | One of the materials of the sound. | the first one |
| `seed` | Another take. | the count of the effects with this sound before it |
| `pan` | From -1 to 1, or two places. | the place of the mark, or 0 |
| `distance` | From 0.3 to 300 meters. | near |
| `level` | Decibels from -36 to 18. | 0 |
| `bed` | A sound that stays under a scene. For a `loop`, a `run`, or a WAV. | false |
| `fade` | Seconds at both ends. | 0.8 for a bed, 0.12 for a sound that stays |

With a sound of `foley.py`, or with one of these keys, an effect is on a stereo track of its own, and the loudness pass uses one gain and a limiter. `mix.music` sets how the beds make room, and its defaults apply to a film with no score. A film with only the first five sounds and plain WAV effects is mixed as before, to the sample.

How the sounds are made:

- A thing that is hit is its modes. The loss factor of its material sets the decay of each mode: a mode of frequency f falls by 60 dB in 2.2 / (f × loss) seconds, and not slower than a thing that stands on something. The contact is a half of a sine, so a soft or slow contact leaves the high modes alone.
- A bubble in water has the frequency 3.26 m/s over its radius (Minnaert), and the loss 0.13 / r + 0.0072 r^-1.5 in each second. Its pitch rises as it comes up. Drops, pouring, a splash, and a river are many bubbles.
- Air, paper and fire are noise whose spectrum moves with the speed of the thing, and events whose levels follow a power law.
- A creak is a row of slips, each at a pull of its own, that knock on the modes of a door. An arc is clusters of snaps with levels of a power law. A motor is four cylinders that each fire a little early or late. A talker is a throat, a mouth that goes from vowel to vowel, and the noise of consonants, and it says no word. A crowd is many talkers, and a size of 4 is twice as many of them.
- A sound that stays is laid from pieces of one take. Each piece starts where the take goes on from its own end, so a projector keeps its 24 beats in a second and a hum keeps its phase.
- A thing that goes by has a level of one over its distance, and the pitch of its speed. A large blow brings its own space.

