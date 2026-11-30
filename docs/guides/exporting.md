---
title: Exporting
nav: Exporting
section: Ship
order: 2
description: Export MP4, WebM, GIF, PNG, and SVG from the command line or from code. Frames rasterize on worker threads and encode in order.
---

## From the command line

```bash
npx vizmatic film my-film.ts --out ./out
npx vizmatic film my-film.ts --format mp4,webm,gif --quality high
npx vizmatic film my-film.ts --look midnight,paper --width 3840
```

MP4 export needs FFmpeg with `libx264`. WebM also needs `libvpx-vp9`. The CLI writes a manifest with sizes and timings beside the files.

## Quality

| Quality | Use | H.264 CRF | Motion blur | Bloom dither |
|---|---|---|---|---|
| `draft` | Checking timing. | 26 | off | off |
| `standard` | The default. | 18 | off | off |
| `high` | Publishing. | 15 | 4 samples | on |
| `master` | Archiving and re-encoding. | 11 | 8 samples | on |

Motion blur evaluates every sampled time and averages real sub-frames across the shutter. `--motion-blur` and `--shutter` set these directly.

The bloom dither is for soft light on a dark look. Without it, the halo of a bright mark is cut to whole levels, and it shows faint contour lines. With it, the halo is smooth, with fine grain of one level. `high` and `master` have the dither, because they make the copy that you publish. `draft` and `standard` do not, because they are for work on a film, and the dither costs time. Measured at 1080p on a loaded laptop, with the dither against without:

| | `standard` | `high` |
|---|---|---|
| Frames per second of the export | 8% to 25% fewer | 1% to 11% fewer |
| Size of the MP4 | 7% smaller to 27% larger | 2% to 20% larger |

`--dither` turns the dither on at any quality, and `--no-dither` turns it off. From code, the option is `dither: true` or `dither: false`. A film in a look with no bloom, such as `paper`, has no dither to turn on, except in [half floats](#half-floats). [Bloom](#bloom) says what each output format keeps of the grain.

MP4 files stay at H.264 level 4.2 at 1080p60, so they play in QuickTime, Quick Look, and on Apple devices. To join another clip to a film without encoding it again, encode the clip with `filmEncoderSettings(quality)` from `vizmatic/stage/export`. QuickTime reads one set of decoder settings from the start of a file, and it stops at a clip that uses different ones.

### Hardware H.264 on macOS

For Apple hardware H.264 encoding, pass `h264Encoder: 'videotoolbox'` to `renderFilmVideo` or `renderRgbaVideo`. The exporter checks that FFmpeg can encode a frame at the requested dimensions and frame rate using Apple hardware. If the check fails, it uses the default software encoder, `libx264`. The result’s `h264Encoder` field records the encoder used. Before publishing a hardware encode, the exporter reads its video packets and checks that every scheduled frame has exactly one presentation timestamp. If the encoder drops a picture or reports an error, the exporter preserves the existing destination file.

Film presets use native VideoToolbox quality 55 for `draft`, 75 for `standard`, 90 for `high`, and 95 for `master`. Higher values ask Apple’s encoder to retain more detail and can produce larger files. The keyframe interval is at most 250 frames. With `renderRgbaVideo`, set `videoToolboxQuality` to an integer from 0 to 100. It defaults to 75. Custom x264 parameters, CRF values other than 18, or tuning other than `animation` keep the software encoder.

When joining independently rendered scenes, call `resolveH264Encoder('videotoolbox', ffmpegPath, { width, height, fps })` from `vizmatic` once. Pass its result as `h264Encoder` with `requireH264Encoder: true` to every scene and the intro. This keeps all segments on the same encoder. If the selected hardware becomes unavailable, the export fails before publishing an incompatible segment.

## Resolution

A film is authored in stage units, so `--width` changes only the pixel count. MP4 and WebM need even dimensions, so the export rounds an odd width or height up to the next even number.

## Stills

`--frame` writes PNG files at the given times. `--poster` also writes the fullest moment at rest, or the time you set with `film({ poster: 12 })`.

```bash
npx vizmatic film my-film.ts --frame 2.5,7 --width 1280
```

`--every` samples the film at an interval, in place of a list of times. `--sheet` joins the stills into one PNG, a contact sheet, with the time under each tile. With `--sheet`, `--width` is the width of one tile and defaults to 480. A sheet has up to 6 rows, and a longer list of times continues on the next sheet.

```bash
npx vizmatic film my-film.ts --every 5 --sheet --columns 4
npx vizmatic film my-film.ts --range 30:60 --every 1 --sheet
```

In code, `renderFilmSheet(film, times, path, { width, columns })` from `vizmatic/stage/export` writes one sheet.

## SVG

A frame is a list of vector paths, so it exports as standalone SVG with no fonts needed.

```bash
npx vizmatic film my-film.ts --format svg --frame 7
```

## Part of a film

`--range` renders part of the timeline, which helps while you adjust one section.

```bash
npx vizmatic film my-film.ts --range 12:18 --quality draft
```

## A movie in parts

One process builds each frame of a film on one core. `--jobs` renders an MP4 in parts, in some processes at a time, and puts the parts together:

```bash
npx vizmatic film my-film.ts --jobs auto
npx vizmatic film my-film.ts --quality high --width 3840 --fps 60 --jobs 4
```

Use it for a film whose frames take long to build, such as solids or thousands of marks. One process builds frames on its main thread and rasterizes them on many threads. So a film whose frames take long to rasterize, such as soft light and blurs, uses many cores already and gets little or nothing from it. `--jobs auto` keeps one process for such a film. Without `--jobs`, one process makes the movie, as before.

Measured on an M5 Max with 18 cores and other load (a load average of 25 to 60), 20 seconds at 1080p and 60 frames a second at `standard`, on the CPU where the row does not say more:

| | 1 process | `--jobs 2` | `--jobs 4` | `--jobs 6` |
|---|---|---|---|---|
| `hydrogen-orbitals` of the examples: 18 ms to build a frame, 22 ms to rasterize it | 39 s | 37 s | 24 s | 17 s |
| A scene of solids: 1.2 s to build a frame | 2397 s | 1204 s | 570 to 597 s | 548 to 721 s |
| A scene of soft light: 5 ms to build a frame, 390 ms to rasterize it | 51 s | 69 s | 67 to 75 s | 88 s |
| Six seconds of the solids with `--backend gpu --dither`, in half floats | 488 s | 375 s | 209 s | 183 s |

The film of the last three rows takes 12 seconds to compile, one time in the command and one time in each process, and that is in these numbers. With six jobs, the other work of the machine left the solids four cores.

The movie has the frames, the times, the sound, the captions, the chapters and the title of a movie of one process. One choice of the renderer, the paint and the encoder is made before the first part, and each part has it. Each part is a closed MP4 that starts with a key frame, and the parts join without a second encode. A seam does not show in motion blur, which looks forward in time from a frame, or in the dither, which depends on the place of a pixel only. A part is half a second to 250 frames long. A movie of one process has a key frame for each 250 frames, so a movie of five minutes has about the size that one process gives it. A short movie has shorter parts and is larger: 5% to 12% for 20 seconds of motion, and three times for 20 seconds of a figure that stands still. The parts depend on the film and on the options only. Two runs with 2 and with 8 jobs give the same bytes with `libx264`, unless FFmpeg or the machine is another one.

- **All processes must have one film.** Each process compiles the film itself. Each one compares its size, its length, its chapters, its captions and three of its frames with those of the command, and one of these frames again after each part. The worker of a part draws its first frame and the first frame of the next part, and neighbors must agree. When something differs, the render stops and says why that happens: a file that changed during the render, a random number with no seed, the clock, or a variable of the environment. Take random numbers from `seededRandom(seed)`. A comment or a file that changes nothing in these frames stops nothing.
- **A frame must not depend on the frames before it.** A part does not draw the frames before it. When a compared frame depends on them, as in `svd-3d` of the examples, the render stops and names the time. Render such a film in one process, with no `--jobs` or with `--jobs 1`.
- `--jobs auto` measures some frames. It counts the frames, the start of a process, the encoder and the load of the machine, and takes the number that makes the movie soonest, at most one for three cores and eight in all. It keeps one process when more would save less than 20 seconds or less than 30% of the time. All processes together take at most a half of the memory of the machine, and 70% of what is free. A process takes about 2 GB at 1080p, and 4 to 6 GB at 4K.
- `--workers` is the number of raster threads of all processes together.
- A process that the system ends, or a browser that fails, is replaced, and its part is rendered again. After three tries of one part, the run stops, and the message names the part by its time.
- A render that stops or fails removes its parts, and the movie of before stays. The next run starts again, and it removes the parts of a run that was killed.
- The heavy parts come first, by the time of two frames of each part. The line of the progress is for all processes, and its ETA counts the cost of the frames that are left.
- `--range`, `--fps`, `--motion-blur`, `--dither`, `--backend`, `--encoder` and several looks go with `--jobs`. Each look is a movie of its own. WebM and GIF do not: with `--format mp4,gif`, the MP4 is made in parts and the GIF in one process, and a command that writes no MP4 stops.
- The processes load the film file, so `--jobs` is an option of the command line. `renderFilmVideo` renders in the process that calls it.

From code, `joinVideoParts` joins closed MP4 parts that you made with one encoder, one size and one frame rate. It adds the sound, the captions, the chapters and the title, and compares each frame of the joined movie with the parts before the movie takes its name:

```ts
import { joinVideoParts } from 'vizmatic'

await joinVideoParts({
    parts: [{ path: 'opening.mp4', frames: 300 }, { path: 'rest.mp4', frames: 1200 }],
    fps: 60, outputPath: 'film.mp4', audioPath: 'narration.wav', title: 'My film',
})
```

## What the frames cost

`--cost` says how long one frame of each shot takes, what takes the time, and how long the render takes. It draws moments of the film and writes no file. Use it before a long render, and after each change that can make a shot slow.

```bash
npx vizmatic film my-film.ts --cost
npx vizmatic film my-film.ts --cost --most-cost 1.2   # an exit code when a frame takes more than 1.2 s
npx vizmatic film my-film.ts --cost --frame 5.9,12    # these moments alone
```

```text
film.ts: 4 moments of 16.0 s, 1920x1080, 30 fps, standard, cpu renderer

   at shot       a frame  up to limit  GPU   JS transfer marks samples once drawn
 1.90 The word  1.28 s ! 1.57 s GPU   1279    0       24    37  5.0/16  317 stone
 5.90 The word  1.06 s ? 2.19 s GPU   1051*   0       25    40  5.0/16      stone
 9.90 The swarm    42 ms  55 ms marks   13   11       18    31 12.5/16  6.9 swarm
13.90 The swarm    34 ms  41 ms marks   17  9.8       14    28 12.4/16      swarm

GPU to once are milliseconds. Their work overlaps in a render, so a frame takes about as long as the
slowest part. The encoder takes 7.8 ms for a frame. * Other programs used the GPU then, so this is
the most that it takes, and it can be much less.

The render with --jobs 1: about 4 min 51 s. 480 frames at 604 ms each, and 1 s to start, to compile
and for pictures at rest.
Most of it: 0.0-8.0 s The word stone 97%.
The slowest part: GPU in 97% of the time.

Other programs used 29% of the GPU between the moments (Google Chrome He 19%, com.apple.WebKit 4%,
WindowServer 4%). A render shares the GPU with them.

Try first:
  stone, 1.90 s (The word)
    it draws 5.0 samples of 16. With 8 at the most it draws 4.4, so the samples are not what to
    change.
    throughAir has 24 steps. With 12 a frame takes 567 ms or less in place of 946 ms or more. Look
    at the picture with fewer.
    march has 160 steps, which it has when none are given, shadow has 44 steps, which it has when
    none are given. Half of them makes no clear difference, so they are not what to change.

2 moments take more than 0.4 s. 1 of them is not sure, because other programs or a machine with no
GPU can be the reason: measure again.
```

Each [shot](narrated-films.html#shots) of the film has a moment in its middle, with its name in the table. A film with no shots, and what is between them, has a part for each chapter and for each change of its GPU pictures. Each part has a moment, and a long part has more, up to 40 in all. `--every <seconds>` takes a moment for each interval in place of that, `--range` measures a part of the film, and `--frame` gives the moments. With `--frame`, there is no estimate of the render. The size, the frame rate and the quality are those of the movie, so `--cost --quality draft --width 768` measures a draft. The moments are drawn by the CPU renderer, and with `--backend gpu` by the GPU renderer. A report for a script comes with `--json`.

| Column | What it is |
|---|---|
| `shot` | The shot, or the chapter. |
| `a frame`, `up to` | The lowest and the highest time of one frame in a render. `!` is over the budget, and `?` is over it with a time that is not sure. |
| `limit` | The slowest part, or `still` where the frames show one picture. Then the time is that of a repeat. |
| `GPU` | The GPU pictures of the frame. |
| `JS` | The film makes its frame, and the numbers for the GPU are packed. |
| `transfer` | The numbers go to the GPU, and the pixels come back. |
| `marks` | The marks of the stage and the bloom, on the main thread and on one raster thread. |
| `samples` | The samples of a pixel that were drawn, as the mean, and those that the first picture asks for. |
| `once` | What is no part of the time of each frame: the programs that the first frame compiled, and a picture at rest, at the first moment that has it. |
| `drawn` | The GPU pictures. One in brackets is at rest, also behind marks that move, and a render draws it one time. |

The parts of a render work at the same time, so a frame takes about as long as the slowest. The page of the browser and the GPU wait for each other, so their times add up. The time of the encoder comes from a short encode of the frames that were drawn, and of repeats. `JavaScript`, `marks` and `transfer` as the limit are work of one thread, and [more processes](#a-movie-in-parts) are faster there. They do not help where the limit is `GPU`, because all processes have one GPU.

The report tries what it recommends. For the slowest shaders, it draws the picture with half of the samples and with half of the steps of `march`, `shadow`, `throughAir` and the longest loops. It says how many samples that saves. It claims a faster frame only when each time of the trial is under each time of the picture as it is, which is drawn before and after the trials in each turn. For a frame that JavaScript limits, it names the uniforms, points, textures, solids and drawings that take the time, how many numbers change from one frame to the next, and a list that is made again with the same numbers.

`--json` prints `{ schemaVersion, command, ok, films }`. Times are in seconds, and shares are from 0 to 1. A key can be added, and a key keeps its meaning in one `schemaVersion`.

| Key of a film | What it is |
|---|---|
| `source`, `title`, `width`, `height`, `fps`, `quality`, `backend`, `device`, `software`, `from`, `to`, `frames` | The film and the part of it that was measured. `software` is true where the processor draws in place of a GPU. |
| `moments` | The slowest first: `time`, `shot`, `scene`, `seconds`, `now`, `high`, `limit`, `gpu`, `javascript`, `transfer`, `marks`, `encoder`, `still`, `compile`, `once`, `sure`, `pictures`, `spent`, `megabytes`, `gpuShared`. `seconds` is the lowest time, `now` the median with the work that the machine has, and `high` the highest. `gpuShared` is the share of the GPU that other programs used just before. |
| `shots` | The parts of the film, the one with most of the render first: `from`, `to`, `name`, `scene`, `pictures`, `seconds`, `share`. Empty with `--frame`. |
| `render` | The render in one process: `seconds`, `now`, `start`, `frame`, and `limits`, the share of the time in which each part is the slowest. Not there with `--frame`. |
| `hints` | `picture`, `shot`, `scene`, `time`, `text`. |
| `machine` | `gpuBusy`, `programs`, `load`, `cores`. |
| `mostCost`, `over`, `unsure`, `ok` | The budget, the moments over it, those of them that are not sure, and if there is none. |

### On a machine with other work

- A moment is some frames in a row, as in a render, and the lowest time of each part counts. A GPU that starts from rest is slow.
- The time of JavaScript is the time that its thread had a core, with Node 23.9 or newer. Other programs do not change it. An older Node has the time of the clock.
- Before each moment, the command looks for a quarter of a second at the GPU and draws nothing. On a Mac with Apple silicon, the system says how much other programs use it. A `*` at a time of the GPU says that they used more than 20% of it, and then the time can be several times too high. The steps are tried only when the GPU is free.
- The time of the GPU is the time until it was done, because no clock of a GPU leaves other programs out on a Mac. The timer queries of WebGL (`EXT_disjoint_timer_query_webgl2`) count the time in the queue there: 16 passes of 154 ms in all gave 1290 ms. The count of the system for each process gives the time of a shared GPU to one of the programs: a shader of 600 ms got 7 ms. Where the browser does not draw with Metal, the timer queries are right and the report takes them.
- When other work makes the render slower now, the estimate has a second time.
- A moment over the budget is not sure when other programs used the GPU that limits it, when the machine has no GPU, or when more threads want a core than there are and the time is not that of the main thread. `--most-cost` ends with an exit code for it too, and a [build](narrated-films.html#the-build) warns and goes on.

Measured on an M5 Max, the estimate and the render of 3 or 4 seconds, one after the other: 652 and 591 ms a frame for a shot that the GPU limits, 873 and 960 ms for one with four GPU pictures, and 136 and 144 ms for one that JavaScript limits. With a load average over 30, two renders of the same shot differ by a factor of 1.6, and an estimate does too.

## Sound

`--audio` adds a track. The audio is padded or trimmed to the film's length. An MP4 gets stereo AAC at 48 kHz and 384 kbit/s, which is what YouTube asks for in an upload. FFmpeg must include AAC.

```bash
npx vizmatic film my-film.ts --audio narration.wav
```

A codec can raise the peaks of a sound, and a player can clip them. The command measures the true peak of the movie after its codec (ITU-R BS.1770), and prints it. It says when that is over -1.5 dBFS, and the movie has the sound of its file.

`--audio-peak -1.5` holds the peak at a limit. The command tries the codec on the sound before it encodes the picture. When the file is under the limit and only the codec is over it, the movie has the sound that much lower, by 0.5 dB at most. A file that is over the limit by itself keeps its sound, and the command says by how much to lower it.

```text
  sound: true peak -1.6 dBFS after the codec, limit -1.5. The codec raises the peaks of narration.wav, so its sound is 0.35 dB lower in the movie.
```

In code, `audioPeak` is the limit to hold, and the output has what was measured and what was done:

```ts
import { renderFilmVideo } from 'vizmatic/stage/export'
import { film, text } from 'vizmatic/stage'

const hello = film({ title: 'Hello' }, (s) => {
    s.add(text('Hello'))
    s.wait(2)
})
const movie = await renderFilmVideo(hello, 'hello.mp4', { audioPath: 'narration.wav', audioPeak: -2 })
console.log(movie.sound?.truePeak, movie.sound?.lowered ?? 0)
```

`joinVideoParts` and `renderRgbaVideo` take `audioPeak` too, and measure nothing without it.

Captions from `s.caption` export as a WebVTT file beside the video.

## From code

```ts
import { compileFilm, film, text, write } from 'vizmatic/stage'
import { renderFilmFrame, renderFilmVideo } from 'vizmatic/stage/export'

const intro = film((s) => {
    s.play(write(s.add(text('Hello', { font: 'text-serif', size: 200 }))))
})

export async function render(): Promise<void> {
    const compiled = await compileFilm(intro, { look: 'paper' })
    await renderFilmVideo(compiled, 'out/intro.mp4', { quality: 'high' })
    await renderFilmFrame(compiled, compiled.duration, 'out/intro.png', { width: 1280 })
}
```

## Bloom

Bloom is part of a look, and export applies it after rasterizing. Pass `bloom` on the film to change it. Set it to `0` for line art that needs exact colors.

Bloom is smooth light over a few of the 256 levels of a channel. Cut to whole levels, it shows contour lines on a dark page. So the export dithers the bloom: a fixed pattern rounds each pixel up or down, and a line becomes fine grain of one level. A pixel that the light does not reach keeps its exact color, except in [half floats](#half-floats), where the dither is over the whole picture. A pixel with alpha 0 gets no grain. The pattern depends on the place of a pixel only, so a still picture has the same grain in every frame and on every run. With motion blur, the dither comes once, after the average of the shutter samples.

Each output keeps a different part of the grain:

| Output | How the light is written |
|---|---|
| PNG | Dithered, unless the option turns it off. The file holds each pixel as rendered. |
| MP4 at `high`, `master` | Dithered, unless the option turns it off. The encoder keeps the grain in the flat dark parts, and not every pixel of it. |
| MP4 at `draft`, `standard` | Cut to whole levels, unless the option turns the dither on. |
| WebM | Dithered or not as an MP4 of the same quality. The VP9 encoder keeps part of the grain, less than H.264 does. |
| MP4 and WebM in [half floats](#half-floats) | The whole picture is dithered, in each look. |
| GIF | Cut to whole levels, with any option. A palette of 256 colors cannot hold the grain. |
| Preview in the browser | Cut to whole levels. |

With the settings of a film alone, the H.264 encoder drops the grain and leaves squares of 16 px in its place. So an MP4 with the dither gets more x264 settings: `subme=6:trellis=0` at `high` and `master`, `aq-strength=1.0:subme=6:trellis=0` at `standard`, and `aq-strength=2.0` at `draft`. They do not change the decoder settings of the file, so a clip with `filmEncoderSettings(quality)` still joins. On a picture with no dither, these settings alone cost 0.6 to 0.7 dB of luma PSNR at `high` and 1.2 to 1.7 dB at `standard`, with the same SSIM. A movie with no dither gets the settings of a film alone.

A PNG still with bloom was about three times as large with the dither. A `draft` with the dither was about half as large again.

## Half floats

`--backend gpu` with the dither paints in half floats. The dither is on with `--dither`, and with the qualities `high` and `master` unless you pass `--no-dither`. With the other exports, each layer of soft light is rounded to a byte before the next layer comes. The rounding errors of many layers add up to contour lines and a wrong brightness, which the dither of the bloom cannot remove. In half floats, only the dithered write at the end rounds to a byte. Use it for a film with many halos, rays, or gradients.

The dither at the end is over the whole picture, in each look, also with no bloom. A gradient and a translucent panel get fine grain of one level. An opaque flat color keeps its exact color. An MP4 also gets the encoder settings that keep the grain, so its default encoder is `libx264`.

Before the export, three sample frames must match the CPU renderer. Where they differ, the check composes the frame on the CPU a second time, in floats. The difference from the CPU picture in bytes is what the CPU rounds, and the check takes it out of that picture. Then the bloom of the CPU over the half floats must give the frame that the export paints. If a check fails, the browser has no canvas in half floats, or the frame is too large, the export paints in bytes, with the usual check. If that check fails too, the export stops, and the message gives the reason for half floats. It also says when a mark has a coordinate that is NaN or infinite, because the two renderers draw such a mark in different ways.

The line about the renderer says which of the two the export used, and why. In `--json`, the manifest, and the result of `renderFilmVideo`, `gpuPrecision` is `half-float` or `byte`.

## Speed

With the CPU backend, each frame compiles to SVG on the main thread and rasterizes on a worker. The exporter chooses the thread count from your CPU count and frame size. Use `--workers` to change it. See the [benchmarks](../benchmarks.html) for measured numbers from the component renderer.

Movie exports default to `--backend auto`. Automatic GPU probing requires at least 300 output frames and at least 1280 × 720 pixels per frame. It also requires at least one of these conditions: more than one motion-blur sample, at least 3840 × 2160 pixels per frame, fewer than eight planned CPU workers, a bloom on a dark look, or a [picture from GLSL](shaders.md). It probes an installed Chrome, Edge, or Chromium, checks sample pixels against the CPU renderer, and measures frame rendering and delivery. Otherwise automatic mode uses CPU. CI disables GPU rendering, including explicit requests. `--backend cpu` forces software rendering; `--backend gpu` requires hardware acceleration and matching samples, and with the dither it paints in [half floats](#half-floats). Set `VIZMATIC_BROWSER_EXECUTABLE_PATH` to select a browser executable. If the browser cannot initialize the film source, Node prepares frames and sends them to the GPU. The same pixel checks apply to both GPU paths. The browser has 60 seconds for each step to load and compile a film, such as one that builds large meshes. A GPU failure during an export fails that export without replacing an existing output file.

Automatic mode compares each sampled frame with the frame just before it in the export. The CPU estimate includes the cost of building every frame and discounts raster work for the share of sampled frames the CPU can reuse. GPU sample time must be more than 15% lower than this estimate, with projected savings exceeding the full elapsed probe, including startup, warmup, sampling, and pixel checks. Probing adds wall time even when CPU wins; compare complete exports on your workload.

GPU drawing uses Canvas and WebGL. Motion blur averages shutter samples before bloom and dithering, and raw RGBA frames go through the same FFmpeg color conversion and encoding as CPU frames. CLI films can compile inside the browser to avoid transferring every draw list. Programmatic films can transfer prepared frames. Small antialiasing differences between renderers are expected; sampled parity checks are a safeguard, not an exhaustive visual review.

Local non-grain HD MP4 exports (`>= 720p`, `>= 60` frames) automatically probe native hardware H.264 encoders (`videotoolbox` on macOS, `nvenc`, `vaapi`, `qsv`, and `amf`) and fall back to `libx264` when none pass. Dithered grain exports, short clips, and CI stay on `libx264` to preserve film animation and grain tuning. Pass `--encoder nvenc`, `--encoder videotoolbox`, `--encoder vaapi`, `--encoder qsv`, `--encoder amf`, or `--encoder libx264` to require a specific encoder, or run `npx vizmatic doctor [--probe-gpu]` to check what this machine supports. Hardware encoders use different quality scales than x264 CRF and do not apply x264 grain tuning, so review dark gradients and fine lines before delivery. `--json` includes the actual renderer, encoder, selection reason, and GPU device when GPU rendering is selected. Catalog CI explicitly uses CPU rendering and `libx264`.

A CPU movie or GIF export compares each frame with the frame before it, on the main thread. A frame that is equal takes the pixels of that frame, and no worker rasterizes it. Two frames are equal when every SVG sample, the dimensions, the bloom and dither settings, and the background value are identical. This applies to generated frames with prepared, embedded image assets. A frame with an unresolved image reference always rasterizes again, because the file can change between two frames. Updaters and every shutter sample still run before this comparison.

With motion blur, shutter samples next to each other with the same SVG share one raster inside a frame. This applies to every frame, with any image, because one frame is one render.

For the comparison, the export keeps the SVG text of one frame and the pixels of one frame in memory. Equal frames share one pixel buffer. A film whose frames alternate between two pictures gets no reuse, because each frame differs from the frame before it.

On macOS, the frames go to FFmpeg through a TCP socket on the loopback address `127.0.0.1`, because the pipe of a child process has 8 KB buffers there. If the export cannot open the socket in 2 seconds, it uses the pipe. Set the environment variable `VIZMATIC_FFMPEG_PIPE=1` to use the pipe at once, for example on a machine whose firewall drops loopback connections.

To measure an export, run the benchmark on a short range of a film:

```bash
pnpm benchmark:export examples/films/lorenz.ts --from 5 --to 15 --quality standard --workers 6,12 --repeat 3
```

It prints the frames per second, the count of frames that a worker computed, the count of frames that took the pixels of the frame before, and the time in each step: the main thread, the raster, the average of the shutter samples, the bloom, and the waits for frames and for the encoder. The load of the machine changes the numbers, so compare two runs only at a similar load.

### Pictures from GLSL

A film with a [`shader`](shaders.md) needs a browser for each output, also with the CPU backend: the export starts one headless Chrome, Edge or Chromium, asks it for the pixels of these pictures only, and closes it. On a machine with no GPU, the browser draws them with the processor, which is slow and right. Without a browser, the export stops and says so. A picture of one frame that takes more than 4 seconds prints a line with its time, and one that takes more than 30 seconds stops the export.

## Cut an excerpt with its soundtrack

Use `planMediaExcerpt` from `vizmatic` to cut a range of displayed frames and the corresponding source audio in one FFmpeg pass. Both streams must start at timestamp zero and run continuously. Supply the source audio sample rate and a constant video rate in whole frames per second. Check that both tracks cover the requested range.

```ts
import { execFileSync } from 'node:child_process'
import { planMediaExcerpt } from 'vizmatic'

const cut = planMediaExcerpt({ startFrame: 135, frameCount: 752, fps: 30, sampleRate: 48000 })
execFileSync('ffmpeg', [
    '-n', ...cut.inputArgs, '-i', 'master.mp4',
    '-map', '0:v:0', '-vf', cut.videoFilter, '-c:v', 'libx264',
    '-map', '0:a:0', '-af', cut.audioFilter, '-c:a', 'aac',
    '-map_chapters', '-1', 'excerpt.mp4',
])
```

The command `vizmatic plan-excerpt 135 752 --fps 30 --sample-rate 48000` prints the same plan as JSON. For each source, put its input arguments before its `-i`. Apply its filters before scaling, resampling, or concatenating. The filters keep samples whose start times fall inside the frame range and reset both output timestamps to zero. They preserve the source sample rate and channel layout. The caller chooses the output codecs and handles subtitles and chapters.

## Reuse encoded GOPs in an MP4

Use `planAvcSplice` to copy complete groups of pictures from compatible constant-frame-rate AVC MP4s. Each range uses zero-based display frames and an exclusive end. Cuts inside a source must land on IDR pictures. The planner compares the AVC decoder configuration, presentation format and packet clocks. It runs FFmpeg in stream-copy mode and checks each outgoing picture packet against its source. It reads local files with FFprobe and FFmpeg on your PATH. Keep the inputs immutable from planning through muxing.

```ts
import { planAvcSplice } from 'vizmatic'

const { concatScript, frameCount } = await planAvcSplice([
    { path: 'opening.mp4', startFrame: 0, endFrame: 48 },
    { path: 'master.mp4', startFrame: 48, endFrame: 240 },
])
```

Give `concatScript` to FFmpeg as a concat input with `-copyts -f concat -safe 0 -auto_convert 0 -protocol_whitelist file,pipe -i pipe:0`. Map `0:v:0` with `-c:v copy`. For a finished movie, supply the separately approved audio, subtitles, metadata and chapters as explicit mux inputs. Verify those tracks and the final MP4 against the intended timeline. The example uses a 48-frame boundary shared by both sources.

### Reusing a Canvas pixel readback

For a serial RGBA export, `createCanvasReadback(context, readPixels)` can return the previous pixel snapshot when two consecutive drawings issue the same supported commands. Each frame resets the native context and runs the synchronous drawing callback once. Shapes, text and state changes still execute on the native canvas. A state query, gradient, image, pattern or other untracked operation switches the rest of that export to ordinary readback.

Give the helper exclusive ownership of a fixed-size context. Draw through the context supplied to the callback. Register fonts before starting the export and keep them fixed until it finishes. Use a readback function that returns an owned pixel snapshot. Treat the returned pixels as read-only and finish consuming them before requesting the next frame. Use `stats()` to inspect the number of frames, reused snapshots and whether tracking is still active.

This Node example uses the optional `@napi-rs/canvas` package.

```ts
import { createRequire } from 'node:module'
import { createCanvasReadback } from 'vizmatic'

const require = createRequire(import.meta.url)
const { createCanvas } = require('@napi-rs/canvas')
const canvas = createCanvas(320, 180)
const readback = createCanvasReadback(canvas.getContext('2d'), () => canvas.data())

function drawBar() {
  return readback.frame(ctx => {
    ctx.fillStyle = '#2878b5'
    ctx.fillRect(20, 80, 160, 24)
  })
}

drawBar()
drawBar()
console.log(readback.stats().reused) // 1
```

When many frames hold the same picture, pass `frameIsRepeat` to `renderRgbaVideo`. FFmpeg receives timestamped RGBA packets and expands the holds after color conversion. The export still draws every frame. Return `true` only when the current bytes equal the previous frame. A reused mutable buffer can contain new pixels. With `createCanvasReadback`, compare the cumulative `stats().reused` count before and after drawing each frame. An increase proves the previous snapshot was reused. The result reports the number of full pictures written in `rgbaPackets`.

If a Canvas operation disables command tracking, the callback can return `'compare'` for that frame. The encoder compares consecutive frames that request this check. It sends the first frame in each comparison run and copies changed pixels into one private RGBA buffer. A renderer can reuse a mutable buffer or return a subarray. Each frame still incurs painting and readback costs. This option helps scenes with long holds. Continuously moving scenes pay the comparison and copy costs.
