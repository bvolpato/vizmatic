---
name: vizmatic
description: "Create and render theme-aware diagrams, dense technical figures, explainer films, narrated lessons, and animations with Vizmatic. Choose the film or figure workflow based on the output."
metadata:
  short-description: "Render explainer films and dense technical figures"
---

# Vizmatic

Choose the output surface before writing code:

- **Film** (`vizmatic/stage`): anything that moves to explain a mechanism, proof, system trace, or talk. Real Bezier geometry, TeX, morphs, 3D, domain objects, live `<vz-film>` player, and frame-exact MP4, WebM, GIF, PNG, or SVG.
- **Figure** (`vizmatic` TSX): a dense still for documentation, an engineering paper, or a slide. Renders dark and light PNG and SVG from one source.

Use `createAnimation` (`vizmatic gif` or `vizmatic video`) only to animate an existing TSX figure. Use `createTeachingCanvas(painter)` only when a repository already provides a checked canvas host. Use `vizmatic-scene` (`vizmatic/scene-runtime`) only to evaluate untrusted bare TSX inside an offline QuickJS sandbox. For any new motion, write a film.

## Setup

Reuse an existing CLI or project dependency first (`npx --no-install vizmatic --help` or `command -v vizmatic`). Ask before adding dependencies to an existing repository or installing globally.

- **Runtime**: Node.js 20 or newer.
- **Video and audio**: FFmpeg with `libx264`, `libvpx-vp9`, and `aac` for MP4, WebM, and audio muxing.
- **Local speech and sound**: `uv` on `PATH` for `vizmatic narrated` (local Kokoro TTS and Whisper transcription) and `vizmatic sounds`.
- **pnpm 11**: allow esbuild's install script in the root `pnpm-workspace.yaml` with `allowBuilds: { esbuild: true }` so the CLI can compile films and frames.

```bash
npm install vizmatic
```

## Film workflow

1. Start from `assets/starter-film.ts`, or scaffold with `npx vizmatic new intro --template explainer`. Templates are `explainer`, `story`, `equation`, `architecture`, `chart`, `deck`, and `narrated` (writes a folder for a voice-driven lesson).
2. Read `references/films.md` for engine rules, relational layout, and domain objects. Lay out every scene with `sceneKit`, `sceneArea`, `row`, `column`, `grid`, `place`, `beside`, `between`, `fitted`, and `boxOf` before typing coordinates; use raw coordinates only for data-driven marks. **Search the catalog before you build an object, a prop, a person, a surface, a sound, or a motion by hand**: `npx vizmatic catalog search "a person who walks"` prints one line for each hit, `npx vizmatic catalog show <id>` prints its parameters, traps, cost, and an example that is a whole file, and `npx vizmatic catalog still <id> --out stills` draws the example to look at. Search by what the picture must show, not by a guessed name, and try other words before you decide that a thing does not exist. `npx vizmatic looks` lists the looks (`midnight`, `paper`, `blueprint`, `chalk`, `neon`).
3. Check static and motion frames, and fix reported errors. Each finding includes timestamps, `box` in canvas pixels, and `stage` center in authoring coordinates.
   ```bash
   npx vizmatic check intro.ts --json
   npx vizmatic check intro.ts --motion --text-gap 0.3 --text-size 26 --empty-space 0.5 --json
   ```
   `--motion` scans every frame for crossfade collisions (`film.text_overlap`), blank gaps (`film.blank`), and text that leaves too fast to read (`film.text_brief`). `--flashes` turns it on too, and finds things that flash for some frames at a border (`film.flash`). `--picture-report` draws a film of pictures small, and reports stretches where nothing changes while the voice speaks, a film with no dark side, and shots with the same picture. Pass `--content-top 200` when a pinned heading stays visible, `--stepped` for chapter decks, and `--look midnight,paper` to verify multiple looks.
4. Inspect rendered stills and contact sheets visually before full video encoding:
   ```bash
   npx vizmatic film intro.ts --frame 2,5.5,9,12 --width 1280 --out stills
   npx vizmatic film intro.ts --every 4 --sheet --out stills
   ```
   `--sheet` joins sampled frames into timestamped contact sheets (`--columns <n>` sets grid width). In a film with `shots`, `--every shot --sheet` shows each shot with its name. Use full-size stills for layout review and sheets for pacing. Also inspect browser playback and paused frames at the intended display size: controls and captions must not cover source notes, assumptions, or other essential text.
5. Export when layout and pacing pass inspection:
   ```bash
   npx vizmatic film intro.ts --out dist/films --look midnight,paper --quality high --poster
   ```
   Useful flags: `--format mp4,webm,gif,png,svg`, `--quality draft|standard|high|master`, `--dither|--no-dither`, `--range 12:18`, `--audio narration.wav`, `--workers <n>`, `--jobs auto`, and `--json`. `film-manifest.json` lists every generated artifact. MP4 output uses QuickTime-compatible H.264, embeds chapters and toggleable captions, and writes a sidecar `.vtt` file when captions exist.

For interactive authoring, `npx vizmatic preview intro.ts` opens a live timeline player that reloads on save, and [Studio](https://bvolpato.github.io/vizmatic/studio.html) provides a browser editor with object tracks that writes film source. Agents should edit source directly.

For movie performance, keep `--backend auto`: demanding local HD exports compare CPU/GPU speed and sampled pixels, while short exports and CI use CPU. `--backend gpu` requires installed Chrome, Edge, or Chromium and hardware acceleration, and `--backend cpu` forces software rendering. `--backend gpu --dither` paints in half floats, so many halos, rays, or gradients over each other have no contour lines. `gpuPrecision` in `--json` is `half-float`, or `byte` where the half floats failed a check, and `backendReason` says why. Local non-grain HD MP4 exports (`>= 720p`, `>= 60` frames) automatically probe native hardware H.264 encoders (`videotoolbox`, `nvenc`, `vaapi`, `qsv`, `amf`) and fall back to `libx264`, while dithered grain exports, short clips, and CI keep `libx264` tuning. Pass `--encoder libx264|nvenc|videotoolbox|vaapi|qsv|amf` to require a specific encoder, or run `npx vizmatic doctor [--probe-gpu] --json` to inspect local accelerators. Inspect dark gradients and fine lines after changing encoders, and report the actual renderer and encoder from `--json`. GPU availability alone does not prove a speedup.

Before a long render, run `npx vizmatic film intro.ts --cost`. It says how long one frame of each shot takes, what takes the time, how long the render takes, and what to try first. Add `--most-cost 1.2` to end with an exit code when a frame takes longer than 1.2 seconds, and `--json` for a script. For a narrated film, run `npx vizmatic narrated cost <folder>`, or put `"render": { "mostCost": 1.2 }` in `film.json` so that a build stops before a render that is too slow.

For a film whose frames take long to build (solids, thousands of marks), add `--jobs auto`: the MP4 renders in parts, in some processes at a time, with the same frames, captions, and chapters as one process. `auto` keeps one process when more would save little time. Each process compiles the film itself, so a film with `Math.random()`, the clock, or a file that you save during the render stops: take random numbers from `seededRandom(seed)`, and save nothing until the render ends. `narrated build` takes `--jobs` too, or `"render": { "jobs": "auto" }` in `film.json`. Do not cut a render into `--range` pieces by hand.

### Engine and timing traps

- **Build nodes inside `film(..., (s) => { ... })`**: bundled fonts and TeX load while the callback runs, so calling `text()` or `tex()` at module top level fails on load.
- **Outer `duration` stretches every child**: `s.play(a, b, { duration })` stretches both `a` and `b` to fill `duration` and ignores inner `duration` or `retime`. For asymmetric transitions, omit outer `duration` and use `delay`: `s.play(fadeOut(oldText, { duration: 0.15 }), delay(fadeIn(newText, { duration: 0.25 }), 0.1))`. Inside a timed `s.play`, use `seq(fadeOut(a), fadeIn(b))`.
- **`morph(a, b)` replaces `a` with `b`**: after a morph, `a` is hidden and `b` stays on stage. Direct later animations at `b`.
- **Never reparent mounted nodes**: do not wrap nodes already on stage in `group()`. Pass arrays to verbs (`fadeOut([a, b])`) and use `spotlight(target, { keep })` instead of manual dimming lists.
- **Guard hidden `dynamic` nodes**: fading a parent or value does not remove a `dynamic(() => ...)` callback from `check`. Return `[]` when its visibility value is near zero.
- **Verify math with `assertEqual`**: import `assertEqual` (plus pure math helpers such as `stableSoftmax`, `combineSoftmaxMass`, `dotProduct`, `multiplyMatrices`, and camera verbs `focusOn` / `resetCamera`) directly from `vizmatic/stage` rather than `node:assert` or root `vizmatic` so the same film runs in browser `preview` and Studio.
- **Keep scientific meaning stable**: share `domain`, `colors`, and `scale` between `scalarField` and `colorBar`; label units and model assumptions. Use `integrateTrajectory` for time-dependent paths, `contourPaths` for level curves, and `isosurface` for implicit geometry. `molecule3d` draws supplied structures; it does not infer chemistry. Read the scientific section of `references/films.md` before using these tools. Keep one-film models in the film rather than adding subject-specific public wrappers.

### Lessons, narrated films, and sound

Read `references/lessons.md` before writing a teaching or narrated film. Start narrated lessons from `npx vizmatic new <name> --template narrated` and drive incremental builds with:

```bash
npx vizmatic narrated build <folder> --draft   # local voice, sound mix, layout check, <name>-draft.mp4
npx vizmatic narrated build <folder>           # full delivery render
```

`narrated({ title, timing, scenes })` renders the title card, manages scene entry and exit fades, attaches chapters and captions, and exposes phrase cues (`c.show`, `c.showWords`, `c.hide`, `c.swap`, `c.on`, and `c.shots` for cuts from one picture to the next) that fail the build if a spoken phrase is missing or ambiguous. Put `{ after: true }` on computed results so numbers appear as the voice finishes saying them rather than spoiling the prediction.

`build --changed` leaves a movie as it is when nothing of the film differs from its last build, and says what differs when it builds again. It sees the folder of the film, the modules that it imports, and Vizmatic. Declare files in other folders in `"inputs"` and variables in `"env"` of `film.json`. Build a film that reads the clock or a network without `--changed`.

For a folder of films, build all of them with one command and never loop over the folders yourself: `npx vizmatic narrated batch <root> --draft` (`--changed`, `--only <id ...>`, `--check-only`, `--films <n>`, `--json`). It goes on after a failure and ends with a table and `<root>/narrated-batch.json`: read each `failed` film there, fix it, and run its `again` command. Then `npx vizmatic narrated gallery <root> --out <folder>` writes one page for a person to watch the films and to export verdicts as JSON. `meta.json` beside `film.json` gives the page a `title`, `description`, `category` and `order`, and `scenes/poster.ts` draws a poster.

Other `vizmatic narrated <step> <folder>` commands (`--dry-run` previews any step):
- `draft`: estimate `timing.json` without audio for early visual layout.
- `voice` / `score` / `marks` / `mix` / `resound`: synthesize speech, compose the score of `score.json`, read the marks of the picture, mix `narration.wav`, or remux updated audio into an existing MP4 without re-rendering frames.
- `loudness` (`--movie`, `--draft`, `--json`): measure the mix, or the movie after its codec, as a broadcast meter does. Never write a script for it.
- `beats --words`: print beat timestamps and spoken words to pick exact cues.
- `check --motion` / `stills` / `sheet`: run layout scans (`--scene <id,...>` scopes stills and sheets).
- `transcribe` / `sync` / `lag` / `probe`: verify TTS pronunciation against `script.json`, check rendered audio-to-video alignment, and inspect streams, chapters, captions, and file hash.

Give the things of the picture their sounds under `mix.effects` of `film.json`: `whoosh`, `flyby`, `cloth`, `wind`, `impact`, `sub`, `boom`, `bass-drop`, `riser`, `reverse`, `click`, `switch`, `button`, `keyboard`, `typewriter`, `shutter`, `projector`, `tape`, `paper-slide`, `page`, `tear`, `crumple`, `pen`, `chalk`, `coin`, `die`, `dice`, `card`, `knock`, `clank`, `glass-ting`, `glass-break`, `stone-slide`, `gears`, `ratchet`, `lock`, `door-open`, `door-close`, `drawer`, `steps`, `drip`, `pour`, `splash`, `waves`, `river`, `rain`, `fire`, `heartbeat`, `breath`, `crowd`, `station-bell`, `train`, `engine`, `servers`, `buzz`, `spark`, `data`, `radio`, `radar`, `sonar`, `clock`, `alarm`, `success`, `failure`, `shimmer`, and the quiet `tap`, `slide`, `latch`, `resolve` and `bell`. An effect names a time, a word, or a mark of the picture: `c.mark('lands', { at: die })` in the scene, after the play that brings the die to rest, and `{ "sound": "die", "mark": "lands", "material": "felt" }` in `film.json`. The moment of a sound is on its time: a hit hits, a `riser` ends, a `whoosh` is at its fastest. `until` makes it go from a word to a word. `{ "sound": "rain", "scene": "night", "bed": true }` stays under a scene and makes room for the voice. `size`, `speed`, `pitch`, `material`, `pan`, `distance` and `level` (decibels) shape it. Use about ten in three minutes, each with a cause on the screen. Read what `npx vizmatic narrated mix <folder>` prints: it names a sound that can cover words. `npx vizmatic sounds sheet` writes a page where a person can listen to all of them. Read the [narrated films guide](https://github.com/bvolpato/vizmatic/blob/main/docs/guides/narrated-films.md) for the full folder contract.

To compose a score, write `score.json` beside `script.json`. `film.json` needs no line for it. Three lines are a complete plan: `{ "tempo": 100, "key": "D major", "mood": "wonder" }`. The moods are `calm`, `intimate`, `wonder`, `tense`, `drive`, `triumph`, `mystery`, `night`, `machine`, `chase`, `lab`, `heist`, `launch` and `heart`. `sections` place a mood and an `energy` from 0 to 1 at a scene, a beat or a word. A section has a shape by itself: a quiet start, a build and one peak, and it breathes at the ends of sentences. Before an `impact` the music makes room by itself. Silence and hits come only from the plan: `stops`, `rests` and `hits` in a section name words or marks of the picture that are in it, such as `"stops": [{ "beat": 2, "word": "physics" }]`, where the music is silent before a blow, rests, or hits together. `"keep": true` keeps the WAV that a finished film has, also with new tools. `moments` put a word on the beat: the step adds the silence before its take to `timing.json` and leaves `script.json` as it is. Plan two or three large moments, each with a `hold` of 3 to 5 seconds after its word, quiet music (energy 0.2 to 0.5) under an explanation, and a `tail` of 3 seconds or more for the last chord. The build runs the step by itself. Read what `npx vizmatic narrated score <folder>` prints: it says how far each moment moved and how loud each section is. You cannot hear the score, so say in the report that a person must listen to it.

To bring a score of the film's own, set `"mix": { "music": { "wav": "assets/score.wav" } }` in `film.json`. The mix keeps its level and makes room in the band of the voice (`carve`). Add `"polish": true` for a studio voice chain.

Read the table that `npx vizmatic narrated mix <folder>` prints: for each scene, how far the music is under the voice in LU, K-weighted and over the spoken words, with the worst scene first. The target is 8 to 12 LU, the loudness of the mix and a true peak of -1.5 dBFS after the codec, and `mix.target` of `film.json` changes it: `{ "under": [8, 12], "loudness": -14, "peak": -1.5 }`. All that plays under the words of a beat together, with the effects and the beds, must be 3 LU or more under the voice. The last line says by how much to change which option. `"music": { "level": "auto" }` brings each scene inside the target, with one slow move at a change of scene, and keeps the loudest moment of the score in its scene. It works for a composed score too. Give `"loudness": -14` for a video site: without it, a mix is at -16. With `"peak"` in the target, the mix and the movie are held there: the codec can raise a peak, and the build takes that from the sound, 0.5 dB at most.

Derive displayed results from the model, label hand-authored inputs and timings as illustrative, and check invariants with `assertEqual`. Keep every visible heading true for its entire lifetime on screen. Report which passages were played with sound and which were reviewed as stills; a person must watch the complete lesson at full speed with sound before publication.

## Figure workflow

1. Start from a bare `.tsx` frame or `assets/starter-frame.tsx`. Omit `width` and `height` while iterating: output starts at `960x540` and auto-grows to fit. Read `references/patterns.md` to choose components, or use `importMermaid` / `importD2` to convert existing diagrams into `GraphDiagram` props.
2. Check both themes and fix every error:
   ```bash
   npx vizmatic check ./frames/diagram.tsx --theme dark,light --json
   ```
3. Render PNG, SVG, or both:
   ```bash
   npx vizmatic render ./frames/diagram.tsx --out ./public/vizmatic --theme dark,light --format both
   ```
   PNG and SVG outputs are alpha-transparent by default; add `--background theme` (or `background={c.bg}`) for an opaque canvas, `--no-crop` to preserve outer margins, and `preset = "engineering";` with `--theme light` for flat technical article figures.
4. Open the rendered PNGs (and any host page embedding them) to verify zero clipped labels, line crossings, low-contrast text, or wasted space.

Figures default to `dense` (10 to 12 px detail type, hairlines, tight gutters): pack real rates, schemas, p99 latencies, ports, and limits into each element. Switch to `density="presentation"` (or `--density presentation`) only for slides viewed across a room.

## Judge your own output

`vizmatic check` catches geometric defects. It does not establish scientific correctness, benchmark validity, or visual quality. Before reviewing composition:

- Check technical claims against primary sources. State assumptions that change the result, such as one process versus many pods, SQPOLL versus ordinary submission, or ideal links versus measured hardware.
- Verify the actual displayed model: probabilities normalize, paired charts use the same distribution, and rank, determinant, and matrix labels match the rendered geometry. Do not change the mathematics to conceal a rendering defect.
- Use a consistent axis scale. Label schematic timelines and synthetic timings explicitly. Claim a measured speedup only for comparable workloads with the hardware, configuration, and source identified.
- Check compiled captions and exported VTT. A new caption replaces the previous cue; leave enough reading time before the next starts.

On every still or figure, verify:

- Can a reader grasp the main point in three seconds?
- Does one color mean one concept throughout, using look tokens (`blue`, `teal`, `yellow`, `ink`, `dim`) in films and semantic tones in figures?
- Are all labels unclipped, clear of strokes, and attached to what they name?
- Is frame space earned with concrete detail or one large central mechanism rather than small boxes floating in empty canvas?
- Is text legible at target viewing size (`>= 26` px on a 1920x1080 lesson watched on phones, `>= 18` px on desktop stills)?

If any answer fails, revise the layout and inspect fresh renders. Return generated file paths, exact commands run, check output summary, and which stills or frames you inspected.

## Common requests

- "Explain this math, proof, or optimization" -> film (`vizmatic/stage`) with `axes`, `plane`, `projectionMark`, `tex`, `morphMatching`, or `scene3d`, driven by `s.value` and `dynamic`.
- "Teach this topic with voiceover" -> narrated film (`npx vizmatic new <name> --template narrated`). Follow `references/lessons.md`.
- "Explain how this works so that anybody understands it" -> film with `tabletop` from `vizmatic/tabletop`: text, numbers, tables, bars and a machine as things on a table. Follow `references/tabletop.md`.
- "Animate a systems trace, queue, or protocol" -> film with `lanes`, `pipeline`, `requestQueue`, `ringBuffer`, `boundary`, `stateGrid`, `bitField`, `eventLog`, `terminal`, or `connector.send`.
- "Animate a model, tokenizer, or eval table" -> film with `layerStack`, `tokens`, `attentionMatrix`, `heatmap`, `matrixProduct`, `barChart`, `scatter`, `tree`, or `table`.
- "Examine claims, quotes, or history" -> film with `passage`, `quote`, `quotePair`, `dateLine`, `tagTrack`, and `sceneKit`.
- "Make a talk or stepped deck" -> film with one `s.chapter` per step (`deck` template), presented via `<vz-film stepped>` and checked with `--stepped`.
- "Create an architecture, sequence, lineage, deployment, or ER diagram" -> TSX figure with `GraphDiagram`, `SequenceDiagram`, `DataflowDiagram`, `DeploymentDiagram`, `TransformerTopology`, or `EntityRelationshipDiagram`.
- "Turn metrics or tradeoffs into a docs figure" -> TSX figure with `DataTable`, `LineChart`, `BarChart`, `ParetoChart`, `QuadrantChart`, and `MetricCard`.

## Starting points

- `assets/starter-film.ts`: stage film with `axes`, a live `s.value` secant-to-tangent limit, and `tex`.
- `assets/starter-frame.tsx`: dense static TSX figure.
- `assets/animated-frame.tsx`: TSX timeline animation (`defineAnimation`) for `vizmatic gif` or `vizmatic video`.
- `references/films.md`: stage engine rules, relational layout, worked `examples/films/` index, domain object patterns, and check codes.
- `references/shaders.md`: `shader`, pictures from GLSL that a GPU draws, with the library of GLSL.
- `references/parts.md`: worlds, things, people and skins for `shader({ parts })`, from `vizmatic/parts`, with no GLSL of your own. Look here before you write a room, water, blocks with words, bells or a person in GLSL, and before you write wood, metal, stone, brick, tiles, paper or fire on paper.
- `references/tabletop.md`: explainers from plain things in stage pixels, from `vizmatic/tabletop`, with a flat view to test what the film teaches and a solid view for the film.
- `references/lessons.md`: planning, checked teaching helpers, phrase-synced narration, motion scanning, and delivery verification.
- `references/patterns.md`: TSX figure component selection, bare vs module frames, Mermaid/D2 import, and timeline animations.
