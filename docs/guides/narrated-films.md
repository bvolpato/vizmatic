---
title: Narrated films
nav: Narrated films
section: Motion
order: 5
description: A film that follows a recorded voice, from a script to a movie with one command. The folder, the script, the scenes, the kit, the build, the checks, and the review.
---

A narrated film explains a topic with a voice, and the picture changes on the words. You write the script, the scenes, and the data. The library makes the voice, the sound mix, the title card, the clock of each scene, the captions, the chapters, and the movie. One command builds it all.

## The voice stays on your machine

The voice is made on your machine, with [Kokoro](https://github.com/hexgrad/kokoro). The transcription that checks the voice runs on your machine too. No text of the script and no sound is sent to a service, so a script with internal content is safe.

The two models come from huggingface.co. A run that makes a take, or a transcript, asks that site for the model files, and downloads them the first time. It sends the name of the files that it wants, and nothing of your film. Once the files are on the disk, set `HF_HUB_OFFLINE=1` and the tools ask nothing:

```bash
HF_HUB_OFFLINE=1 npx vizmatic narrated build my-film --draft
```

A voice run that makes no new take does not load the model, and contacts nobody.

On Apple Silicon, speech synthesis and transcription use Metal Performance Shaders (MPS) when the installed engine supports the GPU. The tools print the selected device. If a Metal operation fails in automatic mode, the tool retries that take or transcript on the CPU. Use `VIZMATIC_NARRATION_DEVICE=cpu` to select the CPU, or `VIZMATIC_NARRATION_DEVICE=mps` to require the GPU. Device selection applies to new work. Existing takes retain their audio and word times.

## Start a film

Two commands make a first movie:

```bash
npx vizmatic new my-film --template narrated
npx vizmatic narrated build my-film --draft
```

The first command writes a folder with a film of two scenes. The second one is the one command of a film. It makes the voice, the sound mix, the layout check and the movie, and writes `my-film/dist/<name>-draft.mp4`. The name of the movie comes from `film.json`.

Then change the script and the scenes, and run the same command again. It runs only the steps that have work to do, and says why it runs or skips each one:

```text
build: voice is skipped: timing.json is the voice of this script, and its 4 takes are on the disk
build: mix is skipped: narration.wav is the mix of this timing and of this film.json
build: beats is skipped: the timing did not change. To print the beats: vizmatic narrated beats my-film
build: check runs: the picture can change with any file of the film
build: render runs: a draft of the whole film
build: record runs: the movie keeps the timing of its picture, for the resound and sync steps
build: ran check, render, record. Skipped: voice, mix, beats.
build: wrote dist/A-Cache-in-Two-Scenes-draft.mp4, a draft. There is no delivered movie yet: a build without --draft writes dist/A-Cache-in-Two-Scenes.mp4.
```

Create the folder inside a project that has `vizmatic` installed, because the scenes import it. The folder needs `"type": "module"` in its `package.json`, which the template has. The build needs [uv](https://docs.astral.sh/uv/), which runs the sound tools and the check of the files, and FFmpeg.

```text
my-film/
  script.json        what the voice says
  film.json          the particulars of this film: the name of the movie, the voice, the sound mix
  film.ts            the film: its title, and one function for each scene
  scenes/kit.ts      what the scenes share: labels, colors, numbers
  scenes/*.ts        one file for each scene
  data/numbers.json  every number on screen
  sources.md         one entry for each fact, with its source
  README.md          the status of the film, how to build it, what was checked, and what was not
  timing.json        the measured voice. The build writes it
  audio/             one WAV for each beat. The build writes it, and git ignores it
  score.json         optional: the plan of a score that the build composes
```

## The script

`script.json` holds the narration. A scene is a chapter of the film. A beat is one take of the voice: a sentence, or a short paragraph.

```json
{
  "timeline": { "intro": 2.4, "pause": 0.6, "gap": 0.4, "tail": 0.5 },
  "scenes": [
    {
      "id": "question",
      "title": "The slow page",
      "beats": [
        { "say": "A page takes 800 milliseconds to build from the database." },
        { "say": "Most requests ask for the same page. So why build it again?", "hold": 1.5 }
      ]
    }
  ],
  "pronounce": { "800": "eight hundred" }
}
```

- `id` names the scene. The film has one function with the same name. An id has letters, digits and hyphens, because it goes into the names of files.
- `title` is the chapter title of the scene in the movie. The title of the film is in the film file.
- `hold` is silence after a beat, in seconds. The default is 0.25. Give the viewer about 1.5 seconds after a result, and more after a question.
- `timeline` has four times in seconds: `intro` for the title card, `pause` for the silence between the title card and the first word, `gap` for the silence between two scenes, and `tail` for the picture after the last word.
- `pronounce` replaces a word before the voice speaks it. Use it for numbers and names that the voice reads wrong. The captions keep the text that you wrote.

### Cues that the script declares

A beat can name the moments of its voice that change the picture. Each one is a cue: an id, the phrase that it stands for, and data that the film may read.

```json
{
  "say": "Then the cache answers in 5 milliseconds: one hundred and sixty times faster.",
  "hold": 1.5,
  "cues": [
    { "id": "cache", "phrase": "the cache answers" },
    { "id": "result", "phrase": "one hundred and sixty times", "data": { "color": "green" } }
  ]
}
```

- `id` is the name that a scene types, with letters, digits, hyphens and underscores. An id names one cue of its scene.
- `phrase` is words of the beat, one after another, in the form that the voice says. The beat says them one time.
- `data` is optional, and the library does not read it. `c.cue('result').data` gives it to the scene.

A scene names the id where it can name a phrase: `c.show('result', time)`, and the same for `c.hide`, `c.swap`, `c.on`, `c.after` and `c.cue`. `c.cues` lists the cues of the scene, each with its beat. The build carries the cues from `script.json` to `timing.json`, and a change of a cue is a change of the script.

Each declared cue must drive something. At the end of the build, the cues that no scene named are one error, by scene:

```text
narration: 2 cues that the script declares drive nothing in the film: scene "answer": cache, result. Use each one in its scene, such as c.show('cache', nodes), or remove it from the script
```

A draft checks cue use in the selected scenes. The clock resolves an exact id first, even when the narration speaks the same word elsewhere. Other strings match spoken phrases. If your course requires every string to be a declared id, enforce that rule when you import the script. Reading `c.cue(id)` counts as a use because a scene can use its time or data to schedule a change itself.

Which to choose:

| | A phrase in the scene | A cue in the script |
|---|---|---|
| Write | `c.show('one hundred and sixty times', time)` | `c.show('result', time)`, and the cue in `script.json` |
| Good for | A short film that one person writes: the script and the scenes change together. | A course, where a person reviews the script apart from the film. |
| The script shows | The words of the voice. | The words, and each moment at which the picture changes. |
| A new wording of the sentence | Changes the scene too. | Changes the phrase of the cue in the script. The scene stays. |
| A moment that the film forgot | Nothing reports it. | The build stops and names the cue. |

Finish the script before you animate. A change of the script after the scenes exist repeats the work on the scenes.

The build writes `timing.json` from the script, with a fingerprint of what the voice was made from: each text, its spoken form, the holds, the times, the voice and its speed. When you change one of them, the build makes the voice of the beats that changed. A single step that reads the timing stops, names the beats that changed, and gives the command to run. So a script and a voice cannot drift apart in silence.

## The film

`narrated()` is the whole entry file of a film:

```typescript
import { narrated } from 'vizmatic/stage'
import timing from './timing.json'
import { answer } from './scenes/answer'
import { question } from './scenes/question'

export default narrated({
    title: 'A cache, in two scenes',
    timing,
    scenes: { question, answer },
})
```

It does what every film needs, so no scene types a time for it:

- It lays the measured voice on the stage, with the captions and the chapters. A caption changes on the spoken word that its next line starts with.
- It sets the text font of the film once: text-serif, which stays readable at the size of a phone. `font: 'sans'` names another. Every text with no `font` has it: the labels of the kit, a `text()` of a scene, and the labels that an object draws.
- It draws the title card from the title, for the `intro` seconds of the script. `intro: { title: 'A cache', subtitle: 'in two scenes' }` gives the card other words, `intro: (s, film) => { ... }` draws a card of your own, and `intro: false` shows none.
- To show an object on frame zero, set `intro: false` and `firstSceneTransition: 'cut'`, then add the object with `s.add` at the start of the first scene. The shell preserves its authored opacity and animations. Later scenes keep their entrance fades.
- It calls each scene at the moment that the picture of the scene opens, and fades in what the scene adds there. Each node fades by itself, so what is behind another node shows through it. For scenes with a sky, a wall or a photo behind other things, set `sceneFade: 'picture'`: a scene then arrives and leaves as one picture. With `sceneFade: 'cut'`, a scene stays whole to its end and the next one is there in the next frame, as in a film with a camera: no fade goes to the background, which is a flash in a film with a light background.
- At the end of a scene, it fades out every node that the scene put on the stage. The picture of the last scene stays while the sound fades, and in the last moments it fades to the background of the film. With `lastSceneTransition: 'cut'` it stays to the last frame, as authored: use it when the last scene ends in a picture of its own, such as an end card that goes to black.

More about the film:

- The scenes run in the order of the script, whatever the order in `scenes` is.
- A scene of the script that the film does not define stops the build. A scene of the film that the script does not have stops it too.
- An error inside a scene has the name of the scene in front of it.
- The film lasts one gap and the tail past the last word.
- The film is as long as its narration, and no longer. A play that ends after its scene stops the build. The message names the scene and the play, and says by how much: `narrated: scene "question": the play of fadeIn that starts at 2.9 seconds ends at 22.9, and the scene ends at 5 seconds, with the hold of its last beat. That is 17.9 seconds too late, so the film would run past its narration.` Give the play a shorter duration, start it on an earlier cue, or give the last beat of the scene a longer `hold` in the script. The last scene may hold its picture for the gap and the tail.
- The film file always holds every scene. For a movie of some scenes, build a draft with `--scene`.
- The other options are the options of `film()`, such as `bloom`, `bleed`, and [`shader`](shaders.md#what-each-shader-of-a-film-has), which is what each shader of the film has.

This is a complete film in one file, which passes `vizmatic check --motion` with no finding. The timing is written by hand here. In a film folder, the build measures it.

```ts
import { narrated, place, sceneKit, type SceneClock, type Stage } from 'vizmatic/stage'

const { area, heading, display, source, claimTag } = sceneKit()
const word = (text: string, start: number) => ({ text, start, end: start + 0.3 })
const timing = {
    intro: 2, lead: 2.6, gap: 0.4, tail: 0.5,
    scenes: [{
        id: 'question', title: 'The slow page',
        beats: [{ say: 'A page takes a long time.', duration: 2.4, hold: 1, words: [word('A', 0), word('page', 0.3), word('takes', 0.7), word('a', 1.1), word('long', 1.3), word('time.', 1.7)] }],
    }],
}

function question(s: Stage, c: SceneClock) {
    // The first picture of the scene. The film fades it in when the title card is gone.
    s.add(heading('The slow page'), source('An invented number'))
    // The kind of the claim that is on the screen, at the right end of the source line.
    claimTag(c, { word: 'ILLUSTRATION' })
    // A change of the picture on a spoken phrase. The layout places the text, and the clock times the fade.
    const time = place(display('800 ms', { color: 'red' }), area)
    c.show('a long time', time)
}

export default narrated({ title: 'A slow page', timing, scenes: { question } })
```

In `timing.json`, `lead` is the time of the first word: the title card and the pause after it. The script has `pause`, and the timing has `lead`.

`film()` and `narration()` are still there. Use them when a film needs another order of work, such as two voices or a scene with no voice.

### The shape of a timing

`narrated()` takes any object of this shape. The voice step writes it as `timing.json`. Another tool can write it from its own sound, such as a course that has its own voice service: this is the contract.

```json
{
  "intro": 0,
  "lead": 0.4,
  "gap": 0,
  "tail": 0.3,
  "scenes": [
    {
      "id": "question",
      "title": "The slow page",
      "start": 0.4,
      "beats": [
        {
          "say": "A page takes 800 milliseconds.",
          "duration": 2.4,
          "hold": 0.45,
          "words": [
            { "text": "A", "start": 0, "end": 0.2 },
            { "text": "page", "start": 0.2, "end": 0.6 },
            { "text": "takes", "start": 0.6, "end": 0.9 },
            { "text": "eight", "start": 0.9, "end": 1.2 },
            { "text": "hundred", "start": 1.2, "end": 1.6 },
            { "text": "milliseconds.", "start": 1.6, "end": 2.3 }
          ],
          "cues": [{ "id": "cost", "phrase": "eight hundred milliseconds" }]
        }
      ]
    },
    {
      "id": "answer",
      "title": "The answer",
      "start": 3.95,
      "beats": [
        {
          "say": "The cache answers.",
          "duration": 1.2,
          "hold": 0.45,
          "words": [
            { "text": "The", "start": 0, "end": 0.2 },
            { "text": "cache", "start": 0.2, "end": 0.6 },
            { "text": "answers.", "start": 0.6, "end": 1.1 }
          ]
        }
      ]
    }
  ]
}
```

Give all times as finite numbers in seconds. Each word starts at or after zero and ends within its beat. The start times and end times must each follow spoken order. The shell allows one millisecond of rounding at the end of a measured take.

| Key | What it is |
|---|---|
| `intro` | The time of the title card. Optional, 0 by default. A film with `intro: false` shows no card. |
| `lead` | The time of the first word of the film, for a first scene with no `start`. Optional, 0.6 by default. |
| `gap` | The silence between two scenes, for a scene with no `start`. The film also ends one gap and one tail after the last hold. Optional, 0.4 by default. |
| `tail` | The picture after that last gap. Optional, 0 by default. |
| `scenes[].id` | The name of the scene. The film has one function with this name. |
| `scenes[].title` | The chapter title. Optional: a scene with none starts no chapter. |
| `scenes[].start` | The film time of the first word of the scene. Optional. Without it, the scene starts one gap after the scene before it. |
| `beats[].say` | The text of the beat. The captions show it, and they change on the times of `words`. |
| `beats[].duration` | The length of the voice of the beat, more than 0. |
| `beats[].hold` | The silence after the beat. Optional, 0 by default. |
| `wait`, `beats[].wait` | The part of the lead or of the hold that a `score.json` added. The sound tools write it. Optional. |
| `beats[].words` | Each word that the voice says, with its `start` and its `end` from the start of the beat. A cue needs them. |
| `beats[].cues` | The cues that the script declares for the beat. Optional. |

What the film makes of it:

- A beat starts when the hold of the beat before it ends. A scene ends when the hold of its last beat ends.
- A scene with a `start` cannot start before the scene before it ends. The time between the two is the lead of the scene: the picture of the scene opens when the scene before it is gone, so it is up before the first word.
- The hold of the last beat of a scene is the time of the scene after its last word. The picture leaves in the last quarter of a second of it. In the example, the question ends at 3.25, and the answer has its picture from then to its first word at 3.95.
- `c.keep` and `c.take` change the two copies 0.3 seconds before the first word of the next scene, with or without a `start`. With `sceneFade: 'cut'`, they change at the cut.
- The film ends one gap and one tail after the last hold. With `gap: 0`, the tail is the time after the last hold.
- An explicit first scene start overrides `lead`. Allow enough time for the title card before that start.

The words are in the form that the voice says: "eight", "hundred", and not "800". A tool with no measured words can estimate them, as the draft step does. The sound steps of this command line read more keys, which they write themselves: `wav` and `text` of a beat, and `voice`, `speed` and `fingerprint` of the file. A film with its own sound needs none of them. The steps of `vizmatic narrated` check the file before they read it, and they ask for a `hold` in each beat.

When importing a course, use the same word forms for the timed words and cue phrases. For example, `3.5` matches a single timed word `3.5`. If the aligner splits it into `3` and `5`, supply the cue phrase as `3 5`. Convert any scene time measured from the opening picture to the start of its first take. Preserve the silence after its last beat, including any rounding to a whole video frame. If the course already stores resolved cue times, compare them with `c.cue(id).start` and `.end` during migration.

## A scene

A scene is a function `(s, c, film)`. `s` is the stage, as in every film. `c` is the clock of the scene: it places a change on a spoken phrase. `film` is the clock of the whole film.

```typescript
export function question(s: Stage, c: SceneClock) {
    // 1. The first picture: what the scene adds here fades in as the scene before it leaves.
    const slow = slowRequest()
    s.add(heading('The slow page'), slow.name)
    // 2. A change on a spoken phrase: the bar grows from its left end, and its time fades in.
    c.show('eight hundred milliseconds', [grow(slow.bar, { from: boxOf(slow.bar).point('left') }), slow.time])
    // 3. Nothing for the end: every node of the scene fades out when the scene ends.
}
```

A scene types no place and no time. The [layout](layout.html) places each node: the kit of the template cuts `area` into three bands, and `place(column([name, row([bar, time])]), band, 'left')` puts a request in one. `c.show`, `c.hide` and `c.swap` start 0.1 seconds before their phrase and fade for 0.3 seconds.

- **The opening.** The film calls the scene one gap and 0.05 seconds before its first word, when the scene before it is gone. The first scene opens when the title card is gone. What the scene adds with `s.add` at that moment is its first picture, and it fades in over a quarter of a second. So the voice never plays over an empty frame, and two headings never share one place. Do not fade the first picture in yourself: the default fade of `fadeIn` is 0.8 seconds, which leaves the frame empty for too long, and the motion check reports it as `film.blank`.
- **The end.** Every node that the scene put on the stage leaves in the last quarter of a second of the scene: the nodes of the opening, and the nodes that came on a word. The picture of the last scene stays to the end of the film. `c.clear([nodes])` is still there, for a node that must leave earlier and for a value that a `dynamic` drawing takes its opacity from.
- **A picture that two scenes share.** When two scenes show one picture at one place, a fade between them looks like a mistake. Each scene builds its own copy. The scene that ends calls `c.keep`, and the scene that starts calls `c.take`. The two copies change places 0.3 seconds before the first word of the next scene, so they must look the same then: the scene that ends first undoes what it changed on its copy.

```typescript
export function question(s: Stage, c: SceneClock) {
    const slow = slowRequest()
    // ...
    c.keep(slow.all)
}

export function answer(s: Stage, c: SceneClock) {
    const slow = slowRequest()
    c.take(slow.all)
    // ...
}
```

### The clock of a scene

| Call | What it does |
|---|---|
| `c.show('a spoken phrase', nodes)` | Fades nodes in, 0.1 seconds before the phrase, in 0.3 seconds. A node, a block of the layout, an animation, or a list. `{ stagger: true }` brings a list one item after another, and all of it before the scene starts to leave. |
| `c.show('a spoken phrase', nodes, { after: true })` | Fades nodes in when the voice has said the phrase: a result. `c.hide` and `c.swap` take the same option. |
| `c.hide('a spoken phrase', nodes)` | Fades out nodes that are on the screen, with the same lead and the same fade. |
| `c.swap('a spoken phrase', out, in)` | The old nodes fade out, and the new ones start to fade in 0.2 seconds later. |
| `c.showWords(text('Be the one they call.'))` | Brings a text in word by word, each word as the voice says it. The words of the text are the cue. The options are `beat`, `lead`, `fade` and `rise`. |
| `c.on('a spoken phrase', build, offset, beat)` | Runs `build` when the voice starts the phrase, for a play of the scene's own. `offset` moves it, in seconds. `beat` searches one beat only. |
| `c.after('a spoken phrase', build)` | Runs `build` when the voice finishes the phrase. |
| `c.onBeat(2, build)` | Runs `build` when beat 2 starts. |
| `c.at(1.5, build)` | Runs `build` at a time from the first word of the scene. |
| `c.cue('a spoken phrase')` | Returns the start and the end of the phrase, in film seconds. For a cue that the script declares, it also returns its `id`, its `phrase`, its `beat` and its `data`. |
| `c.words('a spoken phrase')` | Returns each timed word of the phrase with its start and its end, in film seconds. `c.words(2)` returns the words of beat 2. |
| `c.cues` | The cues that the script declares for the scene, each with its `beat`. |
| `c.title` | The chapter title from the timing, when the scene has one. |
| `c.beats` | The beats of the scene, each with `start`, `end` and `until`. |
| `c.start`, `c.end`, `c.next`, `c.opens` | The start of the first take, the end of the last hold, the start of the next scene's first take, and the time at which the scene before is gone. |
| `c.mark('lands', { at: die })` | Names this moment of the picture for a [sound](#a-sound-on-a-mark-of-the-picture). It draws nothing. |
| `c.shots([[0, make], ['a phrase', make]])` | Cuts from one picture to the next inside of the scene. See [Shots](#shots). |
| `c.keep(nodes)`, `c.take(nodes)` | Hands a picture to the next scene with no fade. |
| `c.clear([title, alpha])` | Fades nodes out just before the scene ends, and brings values to zero in the same time. |
| `film.intro`, `film.gap`, `film.tail`, `film.end` | The time of the title card, the silence between scenes, the picture after the last gap, and the last moment of the film. |

- A cue ignores case and punctuation. A phrase that the voice does not say stops the build, with the name of the scene and the phrase. So does a phrase that the voice says two times in the scene: the message names the beats. Use a longer phrase, or name the beat: the last argument of `on`, `after` and `cue`, and the option `beat` of `show`, `showWords`, `hide` and `swap`.
- The cue of `show`, `hide` and `swap` is a phrase, the id of a cue that the script declares, or the index of a beat for the start of that beat: `c.swap(1, firstList, secondList)`. Their options are `{ beat, lead, fade, stagger, skipShown, after }`, for the one cue that differs.
- A node shows one time. `c.show` brings a node that is not on the screen, so a node of `s.add`, of another cue or of a second list stops the build. `{ skipShown: true }` leaves such a node as it is and brings the rest of a block. It sees only what the scene did in the lines above the call. The fade of a node ends before its scene starts to leave, 0.24 seconds before the end of the scene, or the build stops.
- A cue is in the words that the voice says. When `pronounce` turns "800" into "eight hundred", the cue is `c.on('eight hundred', ...)`. `npx vizmatic narrated beats . --words question` prints the spoken words of a scene with their times.
- A cue is letters and digits, in any script: `c.cue('café')`, `c.cue('東京')` and `c.cue('3.5 stars')` work. A cue with no letter and no digit, such as `'%'`, stops the build: write the words that the voice says for the symbol, such as `'percent'`.

### Shots

A film with a camera cuts inside of a scene. `c.shots` is the list of the pictures of the scene, each with its time.

```typescript
export function bell(s: Stage, c: SceneClock) {
    c.shots([
        [0, () => tower({ camera: cameraPath([[c.opens, far], [c.cue('it falls'), high]]) })],
        ['the rope', () => [rope(), dust()]],
        [c.cue('it lands', 2), () => stones(), 'the blow'],
    ])
    c.show('three tons', display('3 t'))
}
```

- A time is seconds of the film, or a spoken phrase. For a phrase, and for what `c.cue` gives, the cut is 0.15 seconds before the word, because the eye needs a moment for a new picture. A number is exact: `c.cue('the rope').start + 0.2`, or `c.beats[2].start` for the start of a beat.
- The first shot is there when the picture of the scene opens, so give it 0. It takes over from the scene before with a cut, and the last shot waits for the next scene, also in a film whose scenes fade. Only the start and the end of the film do what `firstSceneTransition` and `lastSceneTransition` say.
- The name of a shot is its phrase, or the id of the scene and the number of the shot. A third value is a name of your own.
- The function of a shot makes nodes and calls nothing of the stage, and it runs when a frame needs the shot: see [Cuts](camera.md#cuts). `c.cue`, `c.words` and the times of `c` are free to use in it.
- Call `c.shots` before `c.show` and `s.add`, so that the text is over the pictures. A text of the scene that comes before the call stops the film.

### The voice outside of a scene

A shot and a camera in a file of their own need the times of the voice too. `clockOf(timing)` has them at the top of a module, with no scene and no stage.

```ts
import { cameraPath, clockOf, type TimingFile } from 'vizmatic/stage'

declare const timing: TimingFile // import timing from '../timing.json'
const { word, beat, scene } = clockOf(timing)

/** The camera of the fall: it is at the stone when the voice says "stone" for the second time. */
export const fall = cameraPath([
    [scene('bell').opens, { eye: [0, -20, 8], target: [0, 0, 6] }],
    [word('bell', 2, 'stone', { nth: 1 }), { eye: [0, -6, 2], target: [0, 0, 1] }],
    [beat('bell', 3).end, { eye: [1, -5, 2], target: [0, 0, 1] }],
])
```

- `word(scene, beat, words)` is when the voice starts to say the words in that beat. When the beat has them more than one time, `{ nth: 1 }` is the second one: 0 is the first. `{ edge: 'end' }` is when the voice has said them.
- `beat(scene, index)` has `start`, `end` and `until`. `scene(id)` has `start`, `end`, `next`, `opens` and `beats`, with `cue` and `words` as in the scene.
- A word that the voice does not say stops the film, with the message that `c.on` has. So does a word that the beat has two times, when the call does not say which.
- A narration with a lead or a gap of its own, as `narration(s, timing, { lead: 3 })` has, gives the same to the clock: `clockOf(timing, { lead: 3 })`. Without that, the film stops.

### A text that comes with the voice

`c.showWords` is for the one large line of a moment, such as a title, a question, or the last line of a film. Each word fades in and rises to its place as the voice says it.

```typescript
c.showWords(text('Be the one they call.', { size: 150 }).at(0, -120))
// The voice says these words in two beats, so the call names one of them. The words do not move up.
c.showWords(text('Who do you call?', { size: 120 }).at(0, 300), { beat: 2, rise: 0 })
```

- The voice must say the words of the text, in their order and in one beat. A text with other words stops the build, as a cue does. For a line that the voice says in two beats, make one text for each beat. A number must be in the form that the voice says: for `44%`, use `c.show` with the spoken phrase.
- Case, punctuation and line breaks do not matter. A sign that the voice does not say, such as a dash between two words, comes with the word before it.
- A text shows one time, and `c.hide` takes it away. A text in a group that is on the stage already shows with the group, so call `hide()` on the text before `s.add` of the group. The last word and its fade must end before the scene starts to leave.
- For another kind of motion on each word, take the times from `c.words`, and play it with `s.at`.

### A name before its phrase, a result after it

`c.show` starts before its phrase. That is right for a thing that the voice names: the viewer looks at it while the voice says its name. A result is different. A number that the voice computes must come when the voice has said it, or the picture gives the answer away. `{ after: true }` is for a result.

| | A thing that the voice names | A result that the voice reaches |
|---|---|---|
| The call | `c.show('the cache', box)` | `c.show('one hundred and sixty times', number, { after: true })` |
| The change starts | 0.1 seconds before the first word of the phrase | When the voice has said the last word of the phrase |
| The node is fully there | 0.2 seconds after the phrase starts | 0.3 seconds after the phrase ends |
| With the index of a beat, `c.show(1, ...)` | Starts 0.1 seconds before the take, or when the picture opens if that is later | Starts at the end of the take, before its hold |
| `lead` | Counts back from the start of the phrase. 0.1 by default. | Counts back from the end of the phrase. 0 by default. |

`c.hide` and `c.swap` take the same option: `c.swap('the answer', question, answer, { after: true })` changes the picture when the voice has said "the answer". `c.after('a phrase', build)` is the same moment for a play of your own.

When the last word ends with the recording, leave time for the result before the scene closes. In a nonfinal scene, a default show needs at least 0.54 seconds for its fade and the scene close. A default swap needs 0.74 seconds because the incoming picture waits another 0.2 seconds. A hold of about 1.5 seconds also gives the viewer time to read a short result.

## The kit

`sceneKit()` makes the frame and the labels that the scenes of one film share, in the font of the film. A film makes its kit once, in `scenes/kit.ts`, and each scene imports the helpers that it needs.

```typescript
import { sceneKit } from 'vizmatic/stage'

export const { area, heading, source, label, note, display, chip, claimTag } = sceneKit({ size: 44 })

/** One color has one job through the film. */
export const COLOR = { slow: 'red', fast: 'green', note: 'dim' } as const
```

One number sets every size. `size` is the size of a label, and its default is 36. A display line is 1.78 of it, the heading 1.44, a block of text and the name of a box 0.89, a chip 0.78, and a note, the source line and the claim tag 0.72. So a film for a phone raises `size`, and nothing stays small beside the labels. The other options are the edges of `area`, the place of `heading` and `source`, and the look of every `chip`. The kit follows the font that the film names in `narrated({ font })`, so the font is set in one place. A film can give one part its own size, such as `heading: { size: 70 }`, and each helper takes the options of the object that it makes, for the one place that differs.

| Helper | What it makes |
|---|---|
| `area` | The area that the content of a scene may fill, between the heading and the source line: `left`, `right`, `top`, `bottom`, `cx`, `cy`, `width`, `height`. It is a region of the [layout](layout.html): `area.columns([2, 1])`, `area.rows(3)`, `area.beside(picture, 'right')`. |
| `heading('One microVM')` | The heading of a scene, at its place in the frame. |
| `source('Firecracker docs, 2026')` | The source line of a scene, small and dim, under the area, from its left edge. |
| `claimTag(c, { word, note })` | A tag for the kind of the claim that is on screen, such as MEASURED, at the right end of the source line. |
| `label(text)`, `para(text, width)` | A label, and a block of text that wraps at a width, with no place: the layout places them. |
| `note(text)`, `display(text)` | A small dim note in the size of the source line, and the one large line of a picture, with no place. |
| `label(text, x, y)`, `left(...)`, `right(...)` | A label with its middle, its left edge, or its right edge at x, for a film that types its places. The three share a baseline on one y. |
| `para(text, x, y, width)` | A block of text with its left edge at x and its middle at y. |
| `textWidth(text, size)`, `fitSize(text, width, size)` | The width of a line, and the largest size at which a line fits a width. |
| `chip(text)`, `chipRow(items)` | A short label in a box that fits it, and a row of them. |
| `namedBox(name, { width, height })` | A box of a given size, with a name that is set smaller when it is too wide. |
| `card({ title, figure, caption })` | The card of the library, in the font of the film. |

Make a text with no x and no y, and let the layout place it: `place(column([label('requests'), chip('virtio')]), area, 'top left')`. A text helper also takes the place of its text, and an object such as a chip takes `.at(x, y)`, as every object of the library does. For a name of the code, give a label the mono font: `label('kvm_run', { font: 'mono', color: 'dim' })`.

`textWidth`, `fitSize`, `chip`, `chipRow`, `namedBox` and `card` are the functions of the library with the same names. The kit gives them the font and the look of the film as defaults, and runs the same code. Take them from the kit in a film: one line of text can be 379 pixels wide in the text font and 428 pixels wide in the default font of `text()`, so a measure in another font than the text is drawn in is wrong. Outside a kit, `textWidth` and `fitSize` need the font: `fitSize(name, 220, 40, { font: 'text-serif' })`.

### The claim tag

A claim tag says what kind of claim is on the screen: a measurement, a plan, an illustration. The call puts the tag on the stage, so the scene does not add it. The tag stays as long as the picture of its scene.

```typescript
// One state, for the whole scene.
claimTag(c, { word: 'MEASURED', note: 'our run of June, on 926 questions', color: 'green' })

// A tag that changes: each next state has the time when it starts.
claimTag(c, [
    { word: 'PLAN', note: 'the design of March' },
    { at: c.cue('we measured').start, word: 'MEASURED', color: 'green' },
])
```

- The fields of a state are `word`, `note`, `color`, `noteColor`, `size`, `font`, `noteFont`, `fill` and `at`. A field with another name is an error that names it.
- The tag ends at the right edge of the area, on the line of `source()`, which starts at the left edge. So the two do not meet. `{ place: 'top' }` puts the tag in the top right corner, at the height of the heading.
- `{ until: seconds }` takes the tag away before its scene ends.

### Chips and boxes

A tag, a chip and a row of chips take their width from their text, and they have one rule: `.at(x, y)` places the left end. `anchor: 'center'` places the middle, and `anchor: 'right'` the right end.

- A row wraps only when you give it `maxWidth`. Without it, the row is one line, however long.
- A row with `anchor: 'center'` has the middle of each line at x.

```typescript
const walls = chipRow(['KVM', 'seccomp', 'cgroups', 'namespaces'], { maxWidth: area.width }).at(area.left, 300)
const names = chipRow(['guest', 'host'], { anchor: 'center' }).at(area.cx, 300)
```

A row of chips is a set of names. For the stages of a process with one of them lit, use `steps` of the library, which gives the boxes one width and moves the light.

Two boxes of one size that stand side by side must have names of one size. Give each one the names of the group, and both get the size at which the longest name fits:

```typescript
const names = ['frontend', 'virtual machine monitor']
const boxes = names.map((name) => namedBox(name, { width: 300, height: 120, group: names }))
```

A check mark and a small picture of a kind of thing come from `pictogram`: `pictogram('check', { size: 40, accent: 'green' })`, and `pictogram('logs', { size: 96, color: 'dim', accent: 'yellow' })`. A plain panel behind other marks is `rect(640, 300, { radius: 16, fill: 'surface', stroke: 'grid' })`.

These helpers do not need a kit: `commas(21915584)` gives "21,915,584", `lerp`, `clamp` and `smoothstep` are for a `dynamic` drawing, `capHeight(size)` is the room to keep between a text and a line, and `seededRandom(seed)` gives the same numbers on every build.

### The numbers that the voice says

Keep the screen true. Put every number of the film in a file under `data/`, and assert each number that the voice says before the scene draws:

```typescript
import { assertEqual } from 'vizmatic/stage'
import { N } from './kit'

assertEqual(N.database.ms / N.cache.ms, 160, 'how many times faster the cache is')
```

`assertEqual` stops the build when the data and the narration do not agree. It compares lists and plain objects by their content. It is a part of the library, so the film also runs in `vizmatic preview`, which runs in a browser. Do not import a part of Node in a scene. For another fact of the data, `assert(swaps.length > 100, 'there are not enough swaps')` stops the build with a message of your own.

## The build

One command brings a film up to date, from the script to the movie:

```bash
npx vizmatic narrated build . --draft                  # dist/<name>-draft.mp4, fast, to look at
npx vizmatic narrated build . --draft --scene answer   # dist/<name>-draft-answer.mp4: one scene alone, faster
npx vizmatic narrated build .                          # dist/<name>.mp4: the delivered movie, at standard quality
npx vizmatic narrated build . --quality high           # the same movie for an upload: with motion blur, and slower
npx vizmatic narrated build . --jobs auto              # the same movie in parts, for a film with heavy frames
```

The delivered movie has the `standard` quality: the full size and frame rate, and a picture that looks the same as `high` in a film of fades and short moves. `high` adds motion blur and compresses less, and takes up to twice the time. Use it, or `master`, for the copy that goes to a video site.

The build runs these steps in the folder, in this order. It skips a step that has no work to do, says why, and stops at the first step that fails.

1. `voice` speaks each beat of the script. It keeps each take by the hash of its voice, its speed and its text, so only the beats that changed are made again. It writes `timing.json`. The build skips it when the script did not change.
2. `score` composes the score of a film that has a `score.json`, and puts its moments on the beat. A film without that file has no such step.
3. `mix` places the recorded voice, background pad or score, and selected sound effects on the timeline. When an effect is on a mark of the picture, `marks` runs before it and reads the marks of the scenes. It writes `narration.wav`. The build reuses that file while the timing, mix settings, and authored WAVs are current.
4. `beats` prints where each beat starts and ends, when the timing is new.
5. `check` checks the layout of the film at rest and in every frame. A finding stops the build before the render, because a render takes minutes. `--allow-findings` builds with them.
6. `cost` measures the frames of a film with a budget: `"render": { "mostCost": 1.2 }` in `film.json` is the most seconds that a frame may take. A moment over it stops the build before the render, and `--allow-findings` builds with it. A moment that other programs or a machine with no GPU can have made slow is a warning. In a [batch](#many-films), one film at a time measures. A draft is not measured, and a film without a budget has no such step.
7. The render writes the movie under its name, with the title, the chapters, and the captions inside it. It measures the true peak of the sound [after the codec](#how-loud-the-film-is).
8. `record` writes `<name>.timing.json` beside the movie: the timing that its picture was rendered with.

A run with no change still runs the check, the render and the record. It skips the voice, the score, the mix and the beat list. `--changed` leaves a movie as it is when nothing of the film differs from its last build, and it says what differs when it builds again.

```bash
npx vizmatic narrated build . --changed
```

```text
build: dist/A-Cache-in-Two-Scenes.mp4 is current: nothing of it changed since its build. Without --changed, the build makes it again.
build: dist/A-Cache-in-Two-Scenes.mp4 is made again: scenes/answer.ts changed
```

For that, a build keeps `dist/<name>.build.json` beside its movie. It has the hash of the movie, of the options, and of what the film is made from:

- **The folder:** every file in it, but for `dist/`, `stills/`, `meta.json`, `poster.png`, `node_modules`, dot folders, and the caches of the build (the takes, `marks.json` and `mix.json` in `audio/`, and `__pycache__`).
- **The modules:** each module that the film imports with a fixed `import`, in any place, and Vizmatic with its fonts and its sound tools. Declare a module that the film loads in another way from another place.
- **What `film.json` declares:** `"inputs": ["../data", "../shared/logo.svg"]` names files and folders, and `"env": ["NIGHT_SIZE"]` names variables of the environment. A path that is not there stops the build.

A film that depends on something else, such as the clock, a network, or a file in another folder, declares it, or is built without `--changed`.

The hashes are taken before the first step and after the last one. When they differ, the build has no record and says what changed, and the next `--changed` builds the film again. Only the files that the sound steps write (`timing.json`, `narration.wav` and the WAV of a score) can differ, and only until the check. So a command of `before` that writes new files into the folder costs one more build. A movie with findings of its check is current only with `--allow-findings`.

The build is made so that it cannot spoil a delivered movie:

- In `dist/`, a draft writes only files with "draft" in their name: the movie, its captions, its manifest, the record of its timing, and the record of its build. So no step of a draft writes to a file of the delivered movie there, and the last line of a build says which file it wrote and which one it left. A draft also brings `timing.json`, `audio/` and `narration.wav` up to date, which the delivered movie is made from too. An `output` in `film.json` that ends in `-draft` is refused, because the delivered movie would have the name of a draft.
- The build deletes the old record of a movie before it renders, and writes the new one after the render. So a build that stops at any point leaves a movie with no record, which `resound`, `sync` and `probe` refuse, and never a new picture beside the record of an old one.
- One run at a time works on a folder. A second `vizmatic narrated` command on the same folder stops, and names the run that holds the folder.
- The delivered movie always holds every scene. `--scene` is for a draft only, and a film file cannot ask for a part of the film.
- A step writes only inside the folder of the film.

Each step also runs alone: `npx vizmatic narrated <step> .`

| Step | What it does |
|---|---|
| `voice` | The voice and `timing.json`. |
| `draft` | A timing with estimated times and no sound, for a look at the scenes on a machine that has no voice model. It never replaces a measured timing: beside one, it writes `timing.draft.json`. |
| `score` | The score of `score.json`, locked to the words of the voice. |
| `mix` | The sound mix, and [how loud it is](#how-loud-the-film-is). `--json` prints the report as data. |
| `loudness` | How loud the mix that is there is. It mixes nothing. `--movie` reads the sound of the delivered movie after its codec, `--draft` that of the draft, and a path that movie. It takes `--json` too. |
| `check` | Run the layout check. Use `--text-size 26` for small labels or `--empty-space 0.5` for unused space. Add `--empty-seconds 2` to use a two-second window. Add `--picture-report` to look at [the pictures of the film](cli.md#vizmatic-check). The check also accepts `--motion`, `--json`, `--content-top`, `--text-margin`, `--reading-speed`, `--flashes`, `--flash-seconds`, `--still-seconds` and `--stepped`. |
| `cost` | [What the frames cost](exporting.html#what-the-frames-cost): how long one frame takes, what takes the time, and how long the render takes. `--scene <id,...>` measures some scenes, and `--frame`, `--range`, `--every`, `--quality`, `--width`, `--most-cost` and `--json` are those of `vizmatic film --cost`. |
| `poster` | `poster.png`, the still of a thumbnail. See [The poster](#the-poster). |
| `stills` | One full-size still for each beat. `--scene <id,...>` builds only those scenes, which is fast. `--frame`, `--name` and `--width` choose the times, the folder and the size. |
| `sheet` | Contact sheets. It takes `--every`, `--range`, `--frame`, `--columns`, `--width`, `--scene` and `--name`. |
| `beats` | Where each beat starts and ends. `--words <scene>` prints the spoken words. |
| `transcribe` | A transcript of each take, with the words that differ from the script. |
| `sync`, `lag` | If the picture and the voice of the rendered movie are in step with the timing. |
| `probe` | The streams, the chapters, the captions and the hash of the movie, and if its picture was rendered with this timing. |
| `resound` | A new `narration.wav` in the rendered movie, without a new render of the picture. |

- Before any step, the files of the film are checked in one place. A mistake in `film.json`, `script.json`, `score.json` or `timing.json` is one line: the file, the field, what is wrong, and what to do.
- An option that a step does not have is an error that names the options of the step.
- Each step ends with one line on the error stream: what passed, what did not, and the next command. A check that did not pass ends with a failure. The output of `check --json`, `mix --json`, `loudness --json` and `probe` is the data and nothing else.
- `sync`, `probe`, `resound` and `loudness --movie` read the delivered movie. `--draft` reads the draft, and a path reads that movie.
- `--dry-run` checks the files, prints the steps of a command with the reason of each, and runs none.

### The particulars of a film

`film.json` holds what differs between two films. You change this file, and not a script.

```json
{
  "entry": "film.ts",
  "output": "A-Cache-in-Two-Scenes",
  "look": "midnight",
  "voice": { "name": "af_heart", "speed": 1.12 },
  "check": ["--text-margin", "30"],
  "render": { "workers": 6, "draftWorkers": 3 },
  "before": [["uv", "run", "data/make_numbers.py"]],
  "mix": { "seed": 7 }
}
```

Every key has a default. `render` has the threads, and `"solids": "cpu"` or `"gpu"` says who [draws the solids](three-d.md#who-draws-it). `output` is the name of the movie, and without it the movie has the name of the film file. `check` adds options to the check. `before` lists commands that run before the voice, such as one that computes the data of the film. `inputs` and `env` are for [a build with `--changed`](#the-build). `mix` is described below.

`"render": { "jobs": "auto" }` renders the movie in [parts](exporting.html#a-movie-in-parts), in some processes at a time, and a number in place of `"auto"` sets how many. Use it for a film with heavy frames. `--jobs` of the build replaces it, and `--jobs 1` is one process. `workers` and `draftWorkers` are the raster threads of all processes together.

`"render": { "mostCost": 1.2 }` is the most seconds that [one frame may take](exporting.html#what-the-frames-cost). A build of the delivered movie measures the film before the render and stops when a moment is surely over it, and `npx vizmatic narrated cost .` ends with an exit code.

## Sound

The mixer puts a quiet pad under the voice. Give the things of the picture their sounds: a lock that turns, dice that roll, a train that goes by. Every sound is made on your machine, and no sample is read.

`vizmatic sounds` lists the sounds. `vizmatic sounds sheet --out sounds` writes a page with all of them, a spectrogram for each, and one WAV, so that you can listen to them. In `film.json`, place a sound at a time, at a point in the recorded speech, or on a mark of the picture:

```json
{
  "mix": {
    "effects": [
      { "sound": "rain", "scene": "night", "bed": true },
      { "sound": "lock", "scene": "cell", "beat": 0, "edge": "end", "offset": 0.4 },
      { "sound": "dice", "scene": "table", "word": "roll", "until": { "scene": "table", "word": "stop" }, "material": "felt" },
      { "sound": "die", "mark": "lands" }
    ]
  }
}
```

- **The moment.** A sound has a moment, and it is on the time of the effect. The moment of a hit is the hit. A `riser` and a `reverse` end on it. A `whoosh` is at its fastest, and a `flyby` and a `train` are at their nearest. The list says the moment of each sound.
- **The length.** With `until`, a sound goes from its time to that time. `until` takes the same times as an effect, so a sound can go from a word to a word. `seconds` gives a length too. A hit has its own length, and `until` cuts it.
- **The shape.** `size`, `speed` and `pitch` change a sound: 1, 1 and 0 half steps are as it is. A larger thing is lower, and it rings for longer. `material` is wood, metal, glass, stone, felt or snow, for a sound that has materials. `seed` gives another take of it. Two effects with one sound are two takes.
- **The place.** `pan` is a place from -1 to 1, or two for a sound that moves, such as `[-0.8, 0.8]`. A `flyby` and a `train` go from left to right by themselves, and with a `pan` or a place of the picture they go that way. `distance` is in meters: 1 is near and dry, and 30 is far, softer, darker, and more in the room. All the effects share one small room.
- **The level.** Each kind of sound has its level beside the voice: a blow is as loud as the voice, a door is 5 dB below it, and a pen is 11 dB below it. `level` moves it, in decibels.
- **A bed.** `"bed": true` keeps a sound under a scene: rain, a crowd, a server room. It makes room for the voice as a score does, in the band of the voice and slowly, so nobody hears a fader. With a `scene` and no word, it is as long as the picture of the scene. One that starts later in a scene, on a word or on a mark, ends with the scene too. `fade` sets its ends, in seconds.

`mix` prints where each sound is and how loud, each one measured alone. It also prints each effect that is nearly as loud as the voice in the band of the voice for more than a syllable, because such a sound can cover words, and the level that it needs. `stills/effects-only.wav` has the effects alone.

A sound is a part of the story when the picture shows its cause. Use few, and leave silence around the one that matters. A film of three minutes with ten good sounds is better than one with forty.

### A sound on a mark of the picture

A word is not where a die lands. The scene names the moment, and `film.json` says what it sounds like:

```ts
import { rect, rotate, to, type SceneClock, type Stage } from 'vizmatic/stage'

export function table(s: Stage, c: SceneClock) {
    const die = rect(120, 120, { radius: 20 }).at(-700, -300)
    s.add(die)
    c.onBeat(1, () => {
        // A thing that moves: the sound is as long as the move, and it follows the node across the picture.
        c.mark('flies', { at: die, seconds: 0.6 })
        s.play(to(die, (node) => node.at(400, 260)), { duration: 0.6 })
        // After the play, the time of the stage is its end.
        c.mark('lands', { at: die })
        s.play(rotate(die, 0.2), { duration: 0.3 })
    })
}
```

```json
{ "mix": { "effects": [
  { "sound": "whoosh", "mark": "flies" },
  { "sound": "die", "mark": "lands", "material": "felt" }
] } }
```

- A mark is at the time of the stage where the call is. `offset` moves it, and one before the start of the film stops the build. One name can mark many moments, and each of them gets the sound.
- `at` is a node, a block of the layout, a point such as `[-600, 0]`, or a function of the time that gives one of them. The sound comes from that side of the picture, as the camera shows it. A node that is pinned to the screen stays where it is. Without `at`, the sound comes from the middle.
- In a 3D scene, give the point of the thing: `c.mark('lands', { at: () => view.stagePoint([2, 0, 0]) })`. A scene and its parts have no place on the stage of their own, so they stop the build. A point behind the camera is heard where it was.
- `"scene"` beside `"mark"` keeps to the marks of that scene. `until` can name a mark too: the first one after the start.
- The build reads the marks before the mix, each time, because the picture can change with any file of the film. It mixes again only when a mark moved. `vizmatic narrated marks .` prints them.

### Your own recording, and the pad

To play your own recording in the pause after a beat, save a mono WAV with the film source. Give its path relative to `film.json` in the same effects list.

```json
{ "wav": "assets/clock.wav", "scene": "arrivals", "beat": 0, "edge": "end" }
```

The clip starts at the measured end of the first take in `arrivals`. A WAV uses the same word anchors, offsets, and `until` cutoff as a catalog sound. Its `gain` defaults to 1, which keeps its recorded level as it enters the effects track. The mixer resamples it to 48 kHz and applies the usual stereo balance and final loudness adjustment. Save an edit to the WAV and the next build updates the mix.

Use `"effects": []` to play only the voice and pad. Films that omit both `effects` and `chimes` use the original title and ending bells. To use a sound in another mixer, run `vizmatic sounds render lock --out lock.wav --speed 1.2`. The WAV file contains just the effect, ready to place on a timeline. A WAV of your own takes `pan`, `distance`, `level`, `bed` and `fade` too.

To score an existing recording in another mixer, run `vizmatic sounds bed --voice voice.wav --out bed.wav --palette warm --seed 7`. The output is a stereo 24-bit PCM WAV at the source sample rate with exactly one output frame per input frame. Mix the bed with the original recording at unity gain. It contains only the pad, fades at both ends, and stays about 23 dB below active speech. It rises during longer pauses. Silent recordings produce silence.

To send the same samples directly to another program, pass `--out -`. The WAV header contains the frame count, so the next program can read the bed from a pipe. For example, `vizmatic sounds bed --voice voice.wav --out - | ffmpeg -v error -i pipe:0 bed.flac` writes a lossless FLAC without an intermediate WAV file.

Use `warm` for a balanced chord, `open` to bring out separated notes, or `low` for more bass. The seed controls chord and scene texture choices. To time chord changes to the narration, pass `--timing marks.json` with start times in seconds, for example `{"beats":[0,12,24],"scenes":[0,24]}`. Give the command the complete narration track so that adjacent scenes share the same musical timeline.

To audition a passage, pass `--start-sample` and `--end-sample` in samples per channel at the voice recording's rate. The first sample is included and the end is excluded. The command reads the whole voice for its speech and pause levels, then synthesizes the requested passage on the original musical timeline. To avoid a temporary narration file, pipe a complete PCM WAV stream to `--voice -`. For example, this writes seconds 10 through 12 of the bed for a 24 kHz voice.

```sh
ffmpeg -v error -i voice.flac -ar 24000 -c:a pcm_s16le -f wav pipe:1 |
  vizmatic sounds bed --voice - --timing marks.json --seed 7 --palette warm \
    --start-sample 240000 --end-sample 288000 --out excerpt.wav
```

- The pad stays about 21 dB below the voice while the voice speaks. It rises to 15 dB below only in a pause longer than about 1 second, and to 10 dB below under the title card and after the last word.
- The pad has no loop. The chord changes where a beat of the narration starts, a seeded random walk picks each chord from nine, and each scene has its own texture. `seed` picks the walk. Without a seed, the name of the film picks it, so two films do not share their chords.
- A film can move the levels (`levels`), and place its own rises (`swells`) and bells (`chimes`). Each one names a time in the film, a share of the title card, or a beat, with a spoken word if you want. `tools/narration/README.md` in the package describes each key.
- Keep a bell away from a name. A transcript of one film heard a name wrong with a bell under it. A chime with `until` is silent from the time that you give.
- You cannot hear the mix, and an agent cannot either. `mix` prints [how loud the film is](#how-loud-the-film-is), and it writes the voice, the pad, the effects and the mix under `stills/`, each one alone.
- When only the sound changed, `resound` puts the new `narration.wav` into the rendered movie. The picture is not rendered again.

`resound` must not put a sound into a picture that does not fit it, because the picture and the captions follow the voice. So it checks three things before it replaces a movie, and stops with one line when one of them is wrong:

1. `narration.wav` is the mix of the timing that `timing.json` holds now.
2. The picture was rendered with that timing. The build keeps the timing of a picture beside its movie, and the step compares the two scene by scene. A timing with the same length and other scene starts is another timing, and so is one with a hold that moved inside a scene. A movie with no record that is valid for its picture is refused: the chapters of a movie hold the starts of its scenes only, so they cannot say that a picture fits a timing. Build that movie again.
3. The new movie has every stream, the length, the chapters and the picture of the old one. Each run writes a file of its own, and one rename puts it in the place of the old movie.

When the picture does not fit, build again: the build renders the picture with the new timing.

### A score of your own

A film can bring its own music in place of the pad. The build can [compose it](#compose-a-score), or you save a mono or stereo WAV with the film source. Name the WAV in `film.json`:

```json
{ "mix": { "polish": true, "music": { "wav": "assets/score.wav", "level": -11, "carve": 10 } } }
```

- The score starts with the film. It plays from its first sample, so compose it to the times in `timing.json`. Only the steps that mix need the WAV, so the voice can come first. A score that is longer than the film fades out over its last 2 seconds, and a shorter one leaves silence. The mix prints both lengths when they differ, because a new voice moves the times that the score was made to.
- The score keeps its `level`, in decibels below the voice. While the voice speaks, the score makes room in the band of the voice, in the middle of the image: `carve` says how many decibels. `duck` lowers the whole score while the voice speaks, by 1.5 dB as a default. Raise it for a score that is busy from bass to air, or that plays at its sides.
- The score does not come up between two sentences. It comes back only in a pause that is longer than `minPause` (2.5 seconds of silence): a little in a pause of 3 seconds, and all the way in a pause of 5. It comes back over `release` (3 seconds), and it makes room again over `attack` (2 seconds) before the next word. A take has about 0.75 seconds of silence of its own, so a beat with a `hold` of 2 has a pause of about 2.8 seconds.
- Make the large moments in the score. Where the picture speaks and the voice does not, raise the score before you save it, and bring it back before the next words. Put a sound that the viewer must hear in a short pause, such as the ring of a phone, in `effects`: the mix makes no room in them.
- `"level": "auto"` finds the level that brings each scene inside [the target](#how-loud-the-film-is). A scene that is too near or too far gets a level of its own beside it, and no more than it needs. The fader moves one time at a change of scene, over 4 seconds or more and by 1 dB in a second at most, and it never follows the voice. One scene that is far from the others gets a move of its own, and does not move the others. A scene moves by 6 dB at most: when that is not enough, the mix names the scene, and the score must change there. The loudest moment of the score, over 3 seconds, stays in its scene: another scene gets less, so that the moment that you made the loudest stays it. Where the score gives up much to `carve`, the level can be over 0, where a number may not be.
- `"polish": true` gives the voice the chain of a studio, with a small room. `"loudness": -14` is for a copy that goes to a video site.
- `effects` and `chimes` add their sounds to the score. Without them, a film with a score has no bell. `seed`, `levels` and `swells` shape the pad, so they stop the build beside `music`.
- An edit of the WAV makes the mix again on the next build.

The table of `mix` says how far the music is under the voice in each scene. Then `npx vizmatic narrated sync .` transcribes the sound of the movie. Read what it finds: a word that the transcript misses is a word that the score covers.

### How loud the film is

`mix` measures what it made as a broadcast meter does (ITU-R BS.1770), and `npx vizmatic narrated loudness .` measures it again without a mix. The scene that is the farthest outside the target comes first:

```text
narration.wav: -14.0 LUFS (target -14), true peak -1.6 dBFS (target -1.5 or less)
over the words of each scene: the voice and the music in LUFS, and how far the music is under the voice in LU (target 8 to 12). "all" is the music and the effects together
scene  voice  music  under    all  nearest beat   loudest effect
end    -13.0  -28.7   15.7   14.0  end/1    15.3   -27.3 at 224.1s   3.7 LU too far
again  -13.4  -27.4   14.0   11.9  again/3  10.1   -13.0 at 35.1s    2.0 LU too far
turn   -13.4  -25.6   12.2    5.6  turn/3    7.9    -7.2 at 200.7s   0.2 LU too far, turn/5 2.4 of all
racks  -13.3  -24.9   11.6    9.6  racks/1   9.4   -17.5 at 168.3s
```

- The voice is measured over the words that it says, and the music over the same samples. A rest of the music does not make it quiet, and a scene with no music is not judged.
- A meter weights a sound for the ear and adds both channels. So the number is not an RMS, and not the level of `film.json`. Do not mix the channels to one before you measure with another tool: a wide score then reads 1 to 2 LU quieter than it plays.
- The nearest beat and the loudest effect are there to look at. A beat can be nearer than its scene.
- What covers words is all that plays under them: the music, the effects and the beds together. In no beat may that be nearer than 5 LU less than the near limit, so 3 LU with the default target. A beat with less than one second of words is a word under a blow, and only more than the voice covers it. The table and the last line name such a beat, and say which of the two is the louder one.
- The last line names each scene that is outside, and says by how much to change which option: one level when that is enough, and `"level": "auto"` or the level of the sections of `score.json` when the scenes are too far apart. It does the same for the loudness and for the true peak. `loudness` fails when something is outside, so a script can stop there.
- Music at 15 LU under a voice is hardly heard, and music at 8 LU under it leaves the words clear. In seven delivered films, the transcripts of the 59 beats with the nearest music, with the music and without it, differ in one short word.

The target is 8 to 12 LU, the loudness that the mix is made at, and a true peak of -1.5 dBFS or less. A film can have another one, whole or in part:

```json
{ "mix": { "target": { "under": [8, 12], "loudness": -14, "peak": -1.5 } } }
```

- `under` is for a score. The pad is quieter by design, so it is only held at 8 LU or more, until the film gives `under` itself.
- `loudness` is also what the mix is made at, when `mix.loudness` does not say it. A film with `mix.loudness` alone has that as its target. A film with neither is made at -16 LUFS, which is for a site of your own, and measured against that. A video site plays at -14, and the template has that.
- `peak` is also what the mix and the movie are held at. A codec can raise a peak that is under the limit in `narration.wav`, so the build and `resound` try the codec on the sound first, and take what it adds from the sound: some tenths of a decibel, and 0.5 at most, so that the film stays at its loudness.

A film that does not give `peak` keeps its sound. The build and `resound` read the true peak of each movie after its codec, and say when it is over -1.5 dBFS and what to write.

### Compose a score

The build composes a score from a short plan, `score.json`, beside `script.json`. The score is as long as the film, changes with the story, and has its beat on the words that you choose. Each sound is made on your machine, and no sample is read.

Three lines are a complete plan. Each scene is then one section of the music, and the sections rise to the end of the film:

```json
{
  "tempo": 100,
  "key": "D major",
  "mood": "wonder"
}
```

`film.json` needs no line for it. The step writes `audio/score.wav`, which git ignores with the takes, and the mix plays it in place of the pad. The mix gives it the largest level that leaves the voice clear in its own band, and prints that level. That is quieter than the target in most films. The keys of `mix.music`, such as `level` and `carve`, choose another: `"mix": { "polish": true, "music": { "level": "auto" } }` brings each scene inside the target. Another `wav` is another place for the WAV. It has 17 MB for each minute, so tell git to ignore it.

A plan with sections says where the music changes and how. A plan with moments says which words land on the beat:

```json
{
  "tempo": 120,
  "key": "D major",
  "sections": [
    { "scene": "question", "mood": "tense", "energy": [0.2, 0.4] },
    { "scene": "answer", "mood": "drive", "energy": 0.6 },
    { "scene": "answer", "beat": 1, "word": "faster", "mood": "triumph", "energy": 0.95 }
  ],
  "moments": [
    { "scene": "question", "beat": 1, "word": "again", "grid": "bar", "accent": "bell" },
    { "scene": "answer", "beat": 0, "word": "cache" }
  ]
}
```

#### The beat

A voice has no tempo, so the step moves the voice to the music: it makes the silence before a take longer, until the moment of the take is on a beat.

- A moment and a section name a place: a `scene`, a `beat` (0 by default, and a negative one counts from the end), and a `word` or a phrase of that beat if you want. A beat that says the word two times needs `"last"`: true for the last time, and false for the first. `"edge": "end"` takes the end of the word, or of the voice of the beat.
- `grid` is `"beat"`, `"bar"` or `"none"`. The default is `"beat"`. A bar counts from the start of its section. With `"none"`, the silence stays as you wrote it, and the accent of a moment plays at its own time.
- A section start is a moment too, and it can also start on the nearest beat. The first section starts with the film when it names the first beat of the script.
- The silence before a take can put one moment on the grid. A moment that you list comes first, then a section that starts on a word, then a section that starts with the take. The music of another section in that take starts on the nearest beat, and the step says how far that is. Another moment in that take is an error.
- `maxWait` is the most silence that the step may add before one take. The default is 2 seconds. A moment that needs more is an error that says what to change.
- A timing whose scenes have a `start` of their own comes from another tool, and cannot have a plan.

The step writes the silence that it adds into `timing.json`, as the `wait` of a hold. Your holds in `script.json` do not change. The step starts from them each time, so a second run changes nothing, and another tempo never adds to the silence of the last one. The voice step and the draft step add the same silence. Without `score.json`, the next build takes it out again.

Run `npx vizmatic narrated score .` alone to see where each moment went:

```text
120 beats in one minute, 4 in a bar, D major
  0:03.00     1.1  sections[0]   question/0           from the start of the film
  0:12.00     7.1  moments[0]    question/1 "again"   on a bar, +1.243 s of silence
  0:15.18     1.1  sections[1]   answer/0             the music starts 0.18 s before it
  0:15.50     1.2  moments[1]    answer/0 "cache"     on the beat, +0.487 s of silence
  0:22.50     1.1  sections[2]   answer/1 "faster"    on the beat, +0.355 s of silence
silence added: 2.08 s in 3 pauses
```

The picture follows the voice, so a change on the same word is on the beat with no work:

```ts
import { circle, indicate, text, type SceneClock, type Stage } from 'vizmatic/stage'

/** Beats in one minute, as in score.json. */
const BEAT = 60 / 120

export function answer(s: Stage, c: SceneClock) {
    const ring = circle(180)
    s.add(ring, text('5 ms', { size: 96 }))
    // The plan puts the word on a beat, so the first move and each one after it are on the beat.
    const first = c.cue('faster').start - c.start
    for (let k = 0; k < 4; k++) c.at(first + k * BEAT, () => s.play(indicate(ring), { duration: BEAT }))
}
```

#### The music

A mood chooses the chords, the instruments, the rhythm, and how a moment sounds. The energy, from 0 to 1, says how many of the instruments play and how loud the section is.

| Mood | Energy | Sounds like |
|---|---|---|
| `calm` | 0.3 | A pad and soft keys, with room. |
| `intimate` | 0.25 | A felt piano, near, and a cello line when the energy is higher. |
| `wonder` | 0.45 | A bright pad, a high arpeggio, bells, and voices. |
| `tense` | 0.4 | A low drone, a clock, a heartbeat, short low strings, and drums as it grows. |
| `drive` | 0.6 | An arpeggio, a bass that moves, a kick and a clap, and short strings. |
| `triumph` | 0.9 | Strings, horns, voices, large drums, and the tune of the film. |
| `mystery` | 0.3 | A low drone, plucked strings, a celesta, light far away, and one pipe that sings in the pauses. |
| `night` | 0.3 | Warm ninths, a felt piano, a soft kick, a brush, and a double bass. |
| `machine` | 0.5 | A bass that beats, a row of short notes that never meets the bar, a clock, and hard drums. |
| `chase` | 0.65 | A fast bass and short strings, large drums, toms, and horns. |
| `lab` | 0.4 | Wooden bars, plucked strings, small tones of instruments, and a soft kick. |
| `heist` | 0.45 | A double bass that walks, brushes, snaps, short keys between the beats, all of it with swing. |
| `launch` | 0.75 | A bass that beats, strings and voices that rise, drums that fill up, and the tune. |
| `heart` | 0.4 | A piano, strings, one pipe that sings in the pauses, and voices as it grows. |

The keys of a section, beside its place. All are optional.

| Key | What it is |
|---|---|
| `mood` | One of the table. The default is the `mood` of the plan. |
| `energy` | A number from 0 to 1, or two numbers for a section that grows or fades. The default is the energy of the mood. |
| `chords` | A line such as `"D A/C# Bm7 Gmaj7"`, numerals such as `"vi IV I V"`, a list, or a progression by name: `anthem`, `epic`, `hope`, `rise`, `ballad`, `drift`, `open`, `lament`, `shadow`, `vow`. |
| `bars` | The bars for each chord. The default is about 2.4 to 4 seconds for a chord, by the mood. |
| `instruments` | Exactly what plays, beside what `into` and `accent` name: `pad`, `drone`, `shimmer`, `strings`, `spiccato`, `choir`, `horns`, `lead`, `solo`, `keys`, `pluck`, `mallet`, `pizz`, `seq`, `ping`, `bells`, `bass`, `pulse`, `upright`, `sub`, `kick`, `softkick`, `clap`, `snap`, `brush`, `hats`, `shaker`, `toms`, `taiko`, `tick`. The `lead` (violins and a horn) and the `solo` (a pipe with breath) are the tune, and they play in the pauses. An empty list is silence. |
| `add`, `without` | Instruments beside those of the mood, and instruments that do not play. |
| `into` | What leads into the section: `riser`, `reverse`, `fill`, `impact`, `drop`, `bell`, `taiko`, a list of them, or `"none"`. By default, the step chooses it from the change of energy. |
| `until` | A place where the music of the section ends. It is silent until the next section. |
| `level` | Decibels beside the level that the energy gives, from -12 to 6. |
| `arc` | `false` for a section that keeps one level and does not breathe. |
| `stops` | Places where everything stops. The music is silent before the place, with the end of its reverb only, and all the players hit on the place. `seconds` is the silence, about one beat by default. It starts after the blow before it, so stops can follow each other on three words of one sentence. |
| `rests` | Places where the music rests and rings out. `seconds` is how long, about two bars by default. The music comes back over a second, or hard where a hit, a stop or a moment is. |
| `hits` | Places where all the players hit. |

The keys of the plan: `tempo` (beats in one minute, 100 by default), `meter` (4, or 3 for a waltz), `key` (`"D major"` by default, and `"F# minor"` is one too), `mood`, `seed`, `maxWait`, `keep`, `sections` and `moments`. A plan that names chords and no key gets the key of its chords, and the step prints it. The `accent` of a moment is `bell`, `hit`, `taiko`, `impact`, `drop`, `snap` or `none`, and the mood chooses it by default. The seed chooses the chords of a mood, the tune and each small difference in time and level. Without a seed, the name of the film chooses it, so two films do not share their music.

A `stop`, a `rest` and a `hit` name a word or a beat of the voice, or a mark of the picture. The scene and the beat are those of the section when the place does not say. They are at their own time, and not on the grid: the voice and the picture do not wait for them. A place that is not in its section stops the build, with the times of both.

```json
{ "scene": "wall", "mood": "chase", "energy": [0.4, 0.8],
  "stops": [{ "beat": 2, "word": "physics", "edge": "end" }], "hits": [{ "mark": "lands" }], "rests": [{ "beat": 1, "seconds": 2 }] }
```

A moment can be on a mark too: `{ "mark": "lands", "accent": "taiko" }`. The picture follows the voice, so a plan with a mark needs the beat first: the build puts the moments on the beat, reads the marks, and then composes.

What the step does without being asked:

- **The voice.** A pause that is shorter than 2 seconds, from word to word, is a part of the speech, so no part comes and goes between two sentences. Under the voice, the arpeggio is softer and darker, and no tune plays over it. A blow, a drum or a chord of a piano is softer on a word than in a pause. The mix takes the middle of the image from the band of the voice, so the pads and the strings have their body at the sides. In a section with an energy of 0.75 or more, low strings play the tune softly under it. In a longer pause, the score answers, and a strong section plays its tune. In a pause of more than 2.5 seconds, a section with an energy of 0.55 or more also comes up, slowly, by 4 dB at most, and it is back before the next word. Where a blow opens the section, the blow covers the move: a pause of one second is enough, and it is 5 dB at most.
- **The variation.** Each phrase of four bars has another run, another rhythm or another place on the keyboard than the two before it, so a scene of minutes does not go around in a circle. The tune comes back in another way after each pause.
- **The changes.** A step up in energy gets a riser, a fill, one beat of silence at most, and a blow. A small step gets a swell. A step down gets a low end and room. Before an `impact`, all the music steps back by 10 dB for about two seconds, from the end of the last sentence, and the riser too, so that the blow lands in room. A moment with the accent `impact` has that too. For a turn, put an impact on its word; the music makes room before it. `"arc": false` on the section before a blow takes it away.
- **The end.** The chord before the last one leads home, and the last chord starts on a beat after the last word. Give it a `tail` of 3 seconds or more in `script.json`, or the last word covers it.
- **The desk.** Each section gets the loudness of its energy, from -32.5 LUFS for none to -11 LUFS for all of it, and a small correction to the balance of a record. What is tense stays near also when little plays: a tense section is about 12 LU under the voice, and a quiet one is about 20.
- **The shape.** A section starts with few players and quietly, builds, has one peak, and lets go. The peak is in its longest pause of the voice. At the end of some sentences it breathes: it steps back by 2 to 5 dB for a moment, and it comes back over a second, so nobody hears a fader. No two of these are alike, and they are on no grid. Silence, and a hard return from it, are yours: beside the room before an impact, the step has no stop, rest or hit that the plan does not name. A heart and a night have no blow of their own. The bass is in the middle of the image, and the true peak is -1.5 dB.

Read the plan as a producer. A film needs two or three large moments, and quiet music before each one. Give a large moment a pause of 3 to 5 seconds in the script, because the music is free where the voice is silent. Keep the energy of a section that explains between 0.2 and 0.5.

The WAV has a comment that says what it was composed from. The step leaves a WAV that is the score of this timing and of this plan. The mix and `resound` refuse one of another timing or of another plan. A WAV with no such comment, or one that you edited, is music of your own: the step leaves it as it is, keeps the beat of the plan, and the mix plays it. To compose again, move it away. A score takes about one second for 5 seconds of film.

A new version of the tools composes each score again, and it can sound in another way. A film that is done keeps its WAV with `"keep": true` in `score.json`: the step leaves the WAV that the film has, and composes only when there is none. It says so when the timing or the plan changed after that WAV, because its blows can then be beside the words. To compose again, take `keep` out.

All of it is synthesis. Pads, drums, plucks and bells are near to what a producer uses. Strings, horns and voices are a group of players and not a recording: they work under a voice and in a wide arrangement. The `solo` is one player with breath and vibrato, for a short line in a pause.

## Many films

A course or a channel is a folder of films. Two commands work on all of them: `batch` builds, and `gallery` shows.

```bash
npx vizmatic narrated batch videos --draft             # a draft of each film under videos/
npx vizmatic narrated batch videos                     # the delivered movies
npx vizmatic narrated batch videos --changed           # only the films that changed since their last build
npx vizmatic narrated batch videos --only raft paxos   # these films
npx vizmatic narrated batch videos --check-only        # the layout check of each film, and no sound and no movie
npx vizmatic narrated gallery videos --out review      # review/index.html: a page to watch and judge them
```

Each folder with a `film.json` is a film, at any depth, but for `node_modules`, hidden folders, and folders inside a film. Its id is its path from the root. A `meta.json` beside `film.json` says what the film is for a reader of the list. Each key is optional:

```json
{ "title": "Raft: one log, many machines", "description": "How a cluster agrees on an order.", "category": "Systems", "order": 3, "thumbnailAt": 42 }
```

`order` places the film in the batch and in the gallery. Films with no order come after the others, by their path. `thumbnailAt` is the second of the movie that the gallery shows, for a film with no `poster.png`. Other keys are for other readers. A key that looks like a mistake in one of these has a warning.

### The batch

The batch runs the [build](#the-build) of each film, some at a time. It goes on when a film fails.

- As in the build, each movie is rendered. With `--changed`, a film is left as it is when nothing of it differs.
- `--films <n>` is the number of films at a time. The default is `auto`: about four cores for each film, at most six, and at most a half of the memory. One voice is made at a time, because the voice model takes the whole GPU.
- `--jobs <n>` or `--jobs auto` is the number of processes for the render of one film, as in the build. With more than one film at a time, each one renders in one process unless you pass it.
- `--quality` and `--allow-findings` go to each build.
- A delivered build of a film with a `scenes/poster.ts` also makes its [poster](#the-poster). When only the poster fails, the movie is there, and the command to run again is the one of the poster. A change of `scenes/poster.ts` makes the movie again too, because it is a file of the folder.
- What the steps of a film print goes to `dist/<name>.batch.log` in its folder, and to `dist/<name>.check.log` with `--check-only`.
- The end is a table: the result, the length, the size, the errors and warnings of the check, and the time of each film. A film that failed has the reason, its log, and the command that runs it again.
- `narrated-batch.json` in the root holds the same as JSON, with each finding of each check. `--report <file>` gives it another place, and `--json` prints it in place of the table.
- The command ends with exit code 1 when a film failed, and with 130 when you stopped it. A finding of the check is a failure, as in the build. `--allow-findings` builds with them, and the table counts them.

| Result | What it means |
|---|---|
| `built` | The movie or the poster was made. |
| `current` | With `--changed`: nothing differs from the last build. |
| `checked` | With `--check-only`: the check ran. |
| `failed` | A step stopped the build. |
| `stopped` | You stopped the batch while it worked on this film. |
| `not started` | You stopped the batch before this film. |

### The gallery

The gallery is one page with a player for each film, its chapters, its captions, and the findings of its check. A click on a chapter, a caption or a finding goes to that moment. Give each film a verdict and a note. They stay in the browser, and **Export verdicts** writes them to `verdicts.json`, for an agent or a colleague.

| Key | What it does |
|---|---|
| `space` | Play or pause. |
| `←`, `→` | Back or forward by 5 seconds. |
| `↑`, `↓` | The film before, or the next one. |
| `g`, `b` | The verdict: good, or bad. The same key again takes it back. |
| `n`, `t` | Write a note, or add the time of the movie to it. `Esc` leaves the note. |
| `c`, `f`, `/` | Captions, full screen, and the search. |

A verdict is of one movie file. When a later build makes another file, the page says that the movie changed after the verdict, and the film is to review again. A film whose last build failed shows the reason above the movie of before. Two tabs of one page keep the verdicts of both. The filters show the films to review, the good and the bad ones, those with findings, and those that are not built.

The page asks no network. It plays the movies where they are, so keep the folders together, and run the command again after a build. `--copy` puts the movies beside the page, for a page that goes to another place. The page has the delivered movie of a film, or its draft when there is no other. `--draft` takes the draft first.

### The poster

`npx vizmatic narrated poster my-film` writes `poster.png`. `scenes/poster.ts` draws it, in the way of an intro, with the kit of the film. The still is at two thirds of its one second:

```ts
import { sceneKit, type IntroFunction } from 'vizmatic/stage'

const { display } = sceneKit()

export const poster: IntroFunction = (s) => {
    s.add(display('One log, many machines').at(0, 0))
}
```

The poster has the `look` of `film.json`. For another size, background or bloom, export a film in place of the function: `export default film({ background: '#07090f', poster: 0.5 }, (s) => { ... })`. A film with no such file gives the moment that `narrated({ poster })` names, or one at rest that shows much. `--frame <seconds>` takes another moment.

## Check before a full render

A full render of a long film takes many minutes, and the command line cannot continue a render that stopped. Run these checks first.

1. **The voice.** `npx vizmatic narrated transcribe .` transcribes each take. A voice engine can say a word in a way that a listener hears as another word. Fix it with `pronounce`, and make the take again. A number that the transcript writes in digits or in words is not a difference.
2. **The layout.** `npx vizmatic narrated check .` reports marks off the frame, text on text, text near the edge of the frame, and lines across text, at the moments where the film comes to rest.
3. **The motion.** `npx vizmatic narrated check . --motion` also looks at every frame. It reports two sentences that share pixels while one replaces the other, and 0.2 seconds or more with nothing on screen.
4. **The reading time.** The same scan reports `film.text_brief`: a text that is up for less time than a viewer needs to read it, at 20 characters in one second. Add `--json` and read each one.
5. **Small text and empty space.** Two rules are off until the film asks for them, in the `check` list of `film.json`: `"check": ["--text-size", "26", "--empty-space", "0.5"]`. `film.text_small` reports text under 26 px on a frame that is 1080 high. `film.empty_space` reports more than a half of the frame that stays empty in one piece for 4 seconds or more. A build stops on their findings as on every finding. The [command line guide](cli.html) has what each rule counts.
6. **Flashes.** `npx vizmatic narrated check . --motion --flashes` reports `film.flash`: a picture that comes back for a few frames after its scene, a label that stays over a cut, a shot of two frames. It is off by default. Put `--flashes` in the `check` list of `film.json`, and each build looks for them.
7. **The pictures.** `npx vizmatic narrated check . --picture-report` draws the film small. It reports a picture that stays the same for 4 seconds while the voice speaks, a film with no dark side, and more than three shots with nearly the same picture. It is for a film of pictures. A lesson whose diagrams wait for the voice has many such stretches, so leave it out of the `check` list there.

A still cannot show how long a text stays up. A still at the end of a beat shows every text at full opacity, and the next beat can clear a text one second later. A scan of five delivered films found this defect in each of them: one film showed the result of a demonstration for half a second.

- Bring a text in at the start of the sentence that it supports, and not on its last words.
- For the last text of a beat, raise the `hold` of the beat in `script.json`.
- A row of data that scrolls past as texture is reported too. Leave it, and say so in the README of the film.

Fix each finding, or say in the README of the film why it stays.

## Check the picture

A contact sheet shows a frame at about a quarter of its size. It is good for the pace of a film, and it hides layout defects. The first cut of one film passed two reviews on contact sheets, and a viewer then found six defects on the screen.

So the review method is one full-size still for each beat:

```bash
npx vizmatic narrated stills .                  # every beat, 1920 wide, under stills/beats/
npx vizmatic narrated stills . --scene answer   # the beats of one scene, in a few seconds, under stills/answer/
```

Read each still at full size, one at a time. Read a crop at two times the size for each card, each boundary, and each small picture. Look for these defects:

- a mark outside its frame, or on its border
- text nearer to a figure or a border than the height of its own capital letters
- cards of one row with different layouts, and a figure that is not centered in its space
- a forecast or a continuation that does not start at the last point of what it continues
- a label that is larger than the shape that holds it
- a small picture that does not read as the thing that it stands for
- content in one corner while the rest of the frame is empty for the whole beat

Most of these have an object that prevents them. Do not draw a small picture by hand, and do not lay out a card by hand: use `pictogram(name)`, `card({ title, figure, caption })`, `zone(content, { title })` for a boundary around a group, `namedBox` for a name in a box, and `fitSize` for a label that must fit a shape.

Then read the whole film as contact sheets, for its pace: `npx vizmatic narrated sheet . --every 3`.

## After the render

1. `npx vizmatic narrated probe .` prints the streams, the chapters, and the caption count, and says what a narrated film has and this movie does not. A film of 1080p at 60 frames per second must report H.264 level 42 or lower, because QuickTime can refuse a higher level. A larger picture may have the level that it needs: a film of 3840x2160 at 60 frames per second needs level 52.
2. `npx vizmatic narrated loudness . --movie` measures the sound of the movie after its codec, and each scene of it.
3. `npx vizmatic narrated sync .` compares the timing that the picture was rendered with and the timing of now, scene by scene. Then it transcribes the movie and compares the voice with the timeline. `lag` gives the lag of each take to a sample. Each one fails, and says why in its last line, when the movie is not in step.
4. Extract frames of the movie around each change of scene, and read them. An encoded movie can show a blank frame that a scan of the source missed.
5. Write the README of the film: its status, what it covers, how to build it, what was checked, and what was not checked. Record the hash of the movie with each review.

A check finds layout and encoding defects. It does not find a wrong explanation or a dull scene. Nobody has watched a film until a person watches the movie at full speed with sound. Say in the README if that has happened.

The [lesson reference](../references/lessons.md) has the rules for a film that teaches: the plan, the script, and the changes of picture.
