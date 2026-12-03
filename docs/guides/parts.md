---
title: Parts
nav: Parts
section: Motion
order: 5.5
description: Worlds, things, people, skins and air for a picture from GLSL, with no GLSL of your own. They do not know of each other, and they share light, shadows, mirrors and air. A film can write its own.
---

## A first picture

A picture from [GLSL](shaders.html) can be made of parts: one world, and things, people and air in it. `shader({ parts })` puts them together. The film needs no GLSL.

```film label="A row of blocks in a bright studio"
import { film, shader } from 'vizmatic/stage'
import { block, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.5 - t * 0.06, -2, 0.85], target: [0.02, 0.1, 0.16], lens: 2400, aperture: 0.01, focus: [0, -0.05, 0.08] }),
        parts: [studio(), block({ words: ['Each', 'word', 'has', 'its', 'block'], edges: ['1', '2', '3', '4', '5'], edgeColor: '#1d3f8f' })],
    }))
    s.wait(3)
})
```

Each thing is in the light of the world, throws its shadow, is dark where it stands, and is in the mirror of water and of metal. Put another world in the list, and the same things are in another light.

Units are meters, and z is up. All other options of `shader` are as without parts. A picture with parts has `samples: { film: 16, most: 32 }` and `mostLight: 12` by default.

## The parts of the library

Import them from `vizmatic/parts`. `vizmatic objects` lists them, with `--json` for what to know about each of them. The type of the options says their ranges and their defaults, and a wrong one stops with a message that says what to give.

| Part | What it is |
|---|---|
| `studio({ light, wall, floor, side, sun, panes, back, gloss, size })` | A world: a bright, quiet product studio with a plaster wall, a soft floor, and a window at the side. `light` is `'day'` or `'evening'`. `sun: 0` is an overcast day. `size: 3` is for a person. |
| `stillWater({ light, fog, swell, sun, water })` | A world: still water in fog to the horizon, which mirrors all. `light` is `'white'`, `'gold'`, `'grey'` or `'night'`. Put something dark near the camera. |
| `farWorld({ layers, light, world, eye, lens, horizon, ... })` | A world: [pictures of what is far](#a-far-world-of-pictures), in layers. A lake between woods and hills is a ready set. |
| `cards({ sheets, at, season, lamps, high, vary, ... })` | [Trees, and very many of them](#trees-and-very-many-of-them): an orchard, a wood, an alley, in each season. |
| `cellPanel({ values, cols, kind, width, at, ... })` | [Numbers as cells](#numbers-as-cells): lights behind glass, tiles, or print. |
| `thingGrid({ count, pitch, shape, high, lit, tone, there, ... })` | [Very many of one thing](#very-many-things) in rows and columns, each in its own state. |
| `signs({ words, at, ... })` | [Signs](#signs) place labeled tags, plates, balls and posts in a scene. |
| `glass({ shape, at, size, color, words, ... })` | [Glass](#glass): plates, blocks and rings with light in them. |
| `splinters({ of, at, crack, back, many, from, floor, ... })` | A piece of [glass](#glass) that breaks into pieces of itself, and comes back. |
| `sums({ unit, at, deep, ... })` | [Arithmetic that one sees](#arithmetic-that-one-sees): areas, lengths and levels with the size of their numbers. |
| `block({ words, edges, material, skin, relief, at, ... })` | Blocks of porcelain, wood or metal with a raised or carved word on the face, and a second line on the front edge: tokens, cards, keys, labels. `skin` is another material. |
| `castBell({ words, at, height, green, heat, skin, ... })` | Bells of bronze with a raised word, from new to green. They stand, hang and swing. With no turn, bells and blocks look to -y, to the camera. |
| `coatFigure({ at, color, head, alive, wind, ... })` | A person in a long coat, from behind or from the side. It breathes, shifts its weight and looks around. With no turn it looks to +y, away from the camera. |
| `woodSkin`, `metalSkin`, `hotMetal`, `stoneSkin`, `paperSkin`, `burnEdge` | [Skins](#skins): what things are made of. |
| `stream`, `swarm`, `flyingDrops`, `dustPuffs`, `smokeWisps`, `lightShafts`, `lensBurst` | [Air](#air): what flies through the picture, or over the stage with `overlay`. |

```film label="The same bells and the same person over still water"
import { film, shader, swing } from 'vizmatic/stage'
import { castBell, coatFigure, stillWater } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, shader: { grain: 0.05, vignette: 0.2 } }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [1.2 - t * 0.1, -7.5, 1.15], target: [0, 0.4, 0.8], lens: 1900, aperture: 0.012, focus: [0, 0, 1.2] }),
        parts: [
            stillWater({ light: 'gold' }),
            castBell({ words: ['AUBE', 'SOIR'], height: 0.8, at: (t) => [{ at: [-1, 0, 0.8], swing: swing(t, 0.5, { size: 0.2 }) }, { at: [1.2, 0.3, 0.8], green: 0.95 }] }),
            coatFigure({ at: [{ at: [0.1, -1, -0.1], turn: -0.3 }] }),
        ],
    }))
    s.wait(4)
})
```

## The hours of a film

`hours` is the light of a film over its time, in one place. It is a function of the time. `studio`, `stillWater`, `farWorld` and `tabletop` take it as `light`. All other parts have the light of the world that they are in.

```ts
import { film, hours, shader } from 'vizmatic/stage'
import { block, studio } from 'vizmatic/parts'

export default film({ bloom: 0 }, (s) => {
    const day = hours([[0, { hour: 'dawn', sign: '#5a6b80' }], [8, 'day'], [20, { hour: 'gold', sign: '#ffb04a' }, { seconds: 6 }], [30, 'night']])
    s.add(shader({ camera: { eye: [0.5, -2, 0.7], target: [0, 0, 0.1], lens: 2300 }, exposure: day.uniforms.exposure, parts: [studio({ light: day }), block({ words: ['HELLO'] })] }))
    s.wait(34)
})
```

- The hours of the library are `'night'`, `'dawn'`, `'day'`, `'overcast'`, `'gold'` and `'dusk'`. Each has `toSun`, `sun`, `sky`, `low` (the horizon), `fog`, `exposure` and `lamps`.
- A record changes one, and can have values of the film: a number, some numbers, or a color. What it leaves out is that of the hour before. The first hour has all of them.
- A time is the middle of its turn. The first hour is there at its time. A turn is 2.4 seconds long, or as long as there is room. `seconds` and `ease` are for all, or for one hour as its third value, where it has to fit. `seconds: 0` is a cut.
- In `studio`, an hour gives the height and the color of the sun, and the sun comes through the window of its `side` to the middle of the floor.
- `day.uniforms` has each value as a function of the time, for `uniforms` and `exposure`. `day(t).lamps` is one value at one time.
- On a table, print is light where the hour is dark. `lamp`, `lampAt`, `pool`, `pane`, `open`, `dark` and `glow` of an hour are those of a [light of a place](tabletop.md#materials-themes-and-places).

## Numbers as cells

Warm is plus, cool is minus, and brighter is larger. `cellColor` is that formula, and it is the same one on a table, in a flat `heatmap`, on a `cellPanel` and in GLSL, so a number has one color in a whole series.

```film label="Three vectors of 768 numbers, as panels of lights"
import { cameraPath, film, seededRandom, shader, smoothstep } from 'vizmatic/stage'
import { block, cellPanel, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, shader: { vignette: 0.2 } }, (s) => {
    const random = seededRandom(2), list = () => Float32Array.from({ length: 768 }, () => (random() + random() + random() - 1.5) * (random() + random()) * 0.9), words = ['The', 'robin', 'sings']
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.9, -2.7, 0.75], target: [0, 0, 0.26], lens: 1900, aperture: 0.01 }], [5, { eye: [0.35, -2.2, 0.6], target: [0, 0, 0.26] }]]),
        parts: [
            studio({ light: 'evening', wall: '#4a4a50', floor: '#37373b', sun: 0.3 }),
            cellPanel({ values: words.map(list), at: (t) => words.map((_, i) => ({ at: [(i - 1) * 0.76, 0, 0], filled: smoothstep((t - 0.4 - i * 0.7) / 1.1) })) }),
            block({ words, ink: '#a3242c', at: words.map((_, i) => ({ at: [(i - 1) * 0.72, -0.4, 0] })) }),
        ],
    }))
    s.wait(5)
})
```

- `values` is a list as one reads it, a list of lists for many panels, or a function of the time with `max`. `kind` is `'lights'`, `'tiles'` or `'print'`.
- A place has `list`, `lit` and `filled` besides its turn. A cell that is not filled yet is an empty frame. A zero is a dark cell, and past the last number there is no cell. With a `lean` of `Math.PI / 2`, a panel lies on its back.
- From near, a cell is a lens, a tile or ink. From far, it stands for its neighbors, with no flicker.
- `heatmap(rows, { colors: cellColor.ramp(), domain: [-1, 1] })` is the flat one. `cellColor.glsl()` is `vec3 cellColor(float v)` and `vec3 cellLight(float v)` for a picture of your own.

## Very many things

`thingGrid` is one thing in rows and columns. A ray walks through the cells, so 50,000 cost about as much as 5,000. `count: 50257` fills rows, and `count: [16, 6]` is columns and rows. Row 0 is the nearest one.

```ts
import { film, hash, shader, snap } from 'vizmatic/stage'
import { studio, thingGrid } from 'vizmatic/parts'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [2, -9, 2.6], target: [0, 0, 0.4], lens: 1800 },
        parts: [studio({ size: 4 }), thingGrid({
            count: [40, 40], pitch: 0.2, jitter: 1, wide: 0.6, high: (t, i, j) => 0.5 + 0.3 * hash(i, j), there: (t, i, j) => snap(t, 0.02 * Math.hypot(i - 20, j - 20)), colors: ['#3d5a2a', '#7a8a34'], tone: (t, i, j) => hash(i, j + 50),
            shape: 'float shape(vec3 p) { return min(max(length(p.xy) - 0.012, abs(p.z - 0.2 * high) - 0.2 * high), (length(p - vec3(0.0, 0.0, 0.65 * high)) - 0.06 - 0.04 * seed)); }',
        })],
    }))
    s.wait(3)
})
```

- `high`, `lit`, `tone` and `there` are a number, a list, or a function of the time, the column, the row and the number. A function runs for each thing in each frame, so give lists for what does not move.
- `tone` goes from the first of the `colors` to the last one. `there` grows a thing out of its place, and 0 is none.
- `shape` is `'box'`, `'post'`, `'dome'`, or GLSL with `float shape(vec3 p)` and, if you want, `Surface made(vec3 p, inout vec3 n)`. They can read `high`, `lit`, `tone`, `seed` and `number` of their thing. Keep it in its cell.

## Signs

Use `signs` for up to 256 labeled objects in a shader. List every possible `word` and second `line` in `words`. Each position is the center of a sign. The front faces the negative y axis.

```ts
import { film, shader } from 'vizmatic/stage'
import { signs, studio } from 'vizmatic/parts'

export default film({}, (s) => {
    s.add(shader({
        camera: { eye: [0, -2, 0.6], target: [0, 0, 0.5] },
        parts: [studio(), signs({
            words: ['MAY', 'SEPTEMBER'], size: [0.8, 0.03, 0.32],
            at: [
                { at: [-0.45, 0, 0.5], word: 'MAY' },
                { at: [0.45, 0, 0.5], word: 'SEPTEMBER' },
            ],
        })],
    }))
    s.wait(2)
})
```

By default, signs with the same form, size and number of lines share a letter height before scaling. Hidden signs (`show: 0`) still count. A mark can shrink the text beside it. Use `same: false` to fit each sign separately or `cap` to set the capital height of one word.

Specify `size` as width, depth and height. Choose `box`, `sheet`, `ball` or `post` for `form`. A sheet can `bend`. A ball or post uses its width as its diameter. Materials include `paper`, `enamel`, `wood`, `slate`, `metal` and `plain`. If you override `color` or `ink`, check the contrast under your scene lighting.

To animate signs, pass a function of time to `at`. Keep each sign at the same array index so the shutter follows its motion. Set `mark` to `'check'` or `'cross'` and animate `marked` from 0 to 1 to draw the mark.

## Glass

`glass` is plates, blocks and rings. `lit` is how much light is in a piece, `fill` is how high it stands, and `run` is where a light runs in it. `cells` are colors or numbers side by side.

```film label="A block that fills, plates, and a bar with a light that runs in it"
import { film, lerp, shader, smoothstep } from 'vizmatic/stage'
import { glass, studio } from 'vizmatic/parts'

export default film({ bloom: 0.15 }, (s) => {
    s.add(shader({
        camera: { eye: [0.35, -2.6, 0.75], target: [0.05, 0, 0.38], lens: 2000 },
        parts: [studio({ light: 'evening', size: 1.6, wall: '#2c4a50', floor: '#23363a', sun: 0.35 }), glass({
            words: ['2.43'],
            at: (t) => [
                { at: [-0.5, 0, 0.36], size: [0.8, 0.22, 0.6], color: '#ff9a2e', lit: 1, fill: 0.72 * smoothstep(t / 2), word: t > 2 ? '2.43' : '' },
                { at: [0.28, 0, 0.27], size: [0.5, 0.22, 0.42], color: '#4aa6ff', lit: 0.8 },
                { at: [0.85, 0.1, 0.36], size: [0.42, 0.1, 0.6], color: '#bfeee8', turn: -0.4 },
                { at: [0.2, -0.35, 0.06], size: [1.5, 0.1, 0.09], color: '#5fe0d0', run: lerp(-0.2, 1.2, t / 4) },
            ],
        })],
    }))
    s.wait(4)
})
```

- The color deepens along the way through the glass. The edges are the deepest, with a thin bright line where they catch the light.
- It lights what is near in its color, and the sun throws a colored shadow with light in it. `glow` and `caustics` are how much.
- A ring stands around z. `size` is how wide it is, how thick its wall is and how high it is. `lean` and `roll` turn it.
- `words` are all words of the part. A number is white with a soft dark behind it, so it is read on each color. `bare: true` is a word with no glass.
- A frame of 1920 by 1080 costs 0.05 s with a few blocks, 0.15 s with the 7 rings of the example, and 0.8 s with 60 rings behind each other. A part has up to 64 pieces, and a ray is drawn through the 16 nearest ones. Glass does not bend what is behind it, and it is not in the mirror of water. With other air, the first one in the list of parts is in front.
- In a [light of your own](#a-light-of-your-own), `beyond(r, t, c)` is the color `c` at the distance `t` as it is seen through all air. `through` has one number for what is left, so glass is gray there.

`splinters` is a piece of glass that breaks. It cracks from the blow, its pieces fly and lie down, and with `back` they come back. Before and after that it is the piece, so it stands in place of `glass`.

```film label="A block by day that breaks, and comes back"
import { film, shader } from 'vizmatic/stage'
import { splinters, studio } from 'vizmatic/parts'

export default film({ bloom: 0.12 }, (s) => {
    s.add(shader({
        camera: { eye: [0.6, -2.6, 1], target: [0, 0, 0.3], lens: 2000 },
        parts: [studio({ size: 1.6, floor: '#b5aea2' }), splinters({ of: { at: [0, 0, 0.3], size: [0.6, 0.5, 0.6], turn: 0.5, color: '#ff8a3c' }, at: 1, crack: 0.5, back: 3.4, many: 110, floor: 0, from: [0.1, -0.3, 0.55] })],
    }))
    s.wait(6)
})
```

- `of` is the piece, as in `glass`, and `shape`, `words` and the other options are those of `glass`. It breaks where it is at the time of the blow. Its pieces go on as it moved and turned, and with `back` they come to the place that it has then.
- The blow comes from `from`, and hits the nearest place of the piece. There are many small pieces at that place, and long ones far from it. `power`, `gravity` and `spin` are how they fly. Pieces of what falls fast fall as it did. `floor` is where they lie down.
- Without `back` they are gone after `life` seconds. 130 pieces cost 0.25 to 0.30 s for a frame of 1920 by 1080.
- A picture has up to 5 parts of `splinters`, or 4 with words: each takes 3 or 4 of the 16 textures of a picture.

## Arithmetic that one sees

`sums` is arithmetic as events. A product is an area, a sum is lengths that join, a difference is an end that goes, a share is a part of one flood, a percent is a glass that fills, and a comparison is two things laid on each other. What is drawn has the size of its number at each time.

```film label="Lengths that join, and what is left over"
import { film, shader } from 'vizmatic/stage'
import { glass, studio, sums } from 'vizmatic/parts'

const m = sums({ unit: 0.075, at: [-0.8, 0, 0.1] })
const bars = [6, 7, 8].map((v, i) => m.bar(v, { time: 0.2 + 0.2 * i, at: [0.1 * i, 0.32 * i], high: 0.24, color: ['#ffb347', '#36d6d0', '#7b8cff'][i] }))
const total = m.join(bars, { time: 1.6, seconds: 1.2, is: 21, at: [0, 0] }), other = m.bar(17, { time: 3, at: [0, 0.45], high: 0.24, color: '#ff8f4a' })
m.compare(total, other, { time: 4.2, is: 4 })

export default film({ bloom: 0.15 }, (s) => {
    s.add(shader({ camera: { eye: [0.25, -2.9, 0.7], target: [0, 0, 0.42], lens: 2000 }, parts: [studio({ light: 'evening', size: 1.6, wall: '#2c4a50', floor: '#23363a', sun: 0.35 }), glass({ words: m.words, at: m.pieces })] }))
    s.wait(6)
})
```

- `product(high, wide, { time, at, is })`, `bar(value, ...)`, `join([a, b], ...)`, `take(a, b, ...)`, `pour(a, { wide })`, `share(a, [61, 24, 15], { of: 100 })`, `percent(3, { of: 4 })`, `compare(a, b)`. `at` is the left end and the floor of it.
- `is` says what the number is. It can be rounded, such as 8.6 for 8.58. A false number stops the film with the true one, and so do parts that are not the whole. The numbers that are written have to add up too: 17.2 − 2 = 15.16 stops, and 15.2 does not. `rounded: true` is for rounded numbers, such as 33.3 % three times: half of the last digit for each, and one in all.
- The numbers come from the values, so a piece cannot have a wrong one. `write: false` is pieces with no numbers.
- `m.pieces` is for `glass`. `m.boxes(t)` and `m.labels(t)` are for a flat drawing or for GLSL of your own.

## A far world of pictures

What is far does not change much from one frame to the next, so draw it one time for each hour. `farWorld` puts the pictures in layers at their distances, and goes from one to the next as the hours do. `farWorld.landscape` is a ready set: a lake between woods and hills.

```js
// set.mjs, which the film and plates.mjs both import
import { hours } from 'vizmatic/stage'
import { farWorld } from 'vizmatic/parts'

export const day = hours([[0, 'dawn'], [12, { hour: 'gold', toSun: [-0.16, 0.95, 0.19] }], [24, 'night']], { seconds: 4 })
export const lake = farWorld.landscape({ hours: day, town: true })
```

```js
// plates.mjs, which you run one time with: node plates.mjs
import { renderPlates } from 'vizmatic/stage/export'
import { lake } from './set.mjs'

await renderPlates(new URL('./plates', import.meta.url), lake.plates, { width: 3600 })
```

```js
// film.mjs
import { film, shader } from 'vizmatic/stage'
import { coatFigure, farWorld } from 'vizmatic/parts'
import { day, lake } from './set.mjs'

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({ camera: { eye: [0.5, -8, 1.75], target: [0.4, 0, 2.2] }, exposure: day.uniforms.exposure, parts: [farWorld(lake.from(new URL('./plates/', import.meta.url))), coatFigure()] }))
    s.wait(36)
})
```

- The pictures depend on the hours and not on their times. So in a film with a voice, `plates.mjs` can have `hours([[0, 'dawn'], [1, 'gold']])`, and the film the same hours at its cues.
- Keep `renderPlates` in a script of its own, as here. `vizmatic preview` runs a film in a browser, so a film that imports `vizmatic/stage/export` has no preview. Run the script again after a change of the hours or of the lake: it draws what is another one now, and a preview that is open shows it.
- `seed` is other hills and trees. `gap: [9, 43]` is where the near wood is open, in meters from the middle, and `gap: null` is a wood with no gap. `town: true` is on the far shore behind the gap, and a number is another place there. `season: 'autumn'` has red and gold leaves.
- An hour can have `mist` and `clouds`, from 0 to 1. Look toward the sun with `toSun: [-0.16, 0.95, 0.19]`, where y is away from the camera.
- `renderPlates` draws each picture in about 2 seconds. It stays until it is another one: each picture has in it from which values, GLSL, size and version of the library it was drawn. `again: ['wood-dawn']` draws one in any case, `version: false` keeps what another version drew, and `draw: false` only says what it would draw. Give each film a folder of its own. A picture of yours with the same name stays.
- `from(folder, { ... })` is the options of `farWorld`, with yours in place of them. Its camera was at `[0, -8, 1.6]` and looked along y. Stay near that place, and move to the side for depth. Look up to 50 degrees to the sides: from there on, the pictures go over into the haze.

Pictures of your own are `farWorld.plate({ camera, glsl, uniforms })` with `vec4 light(Ray ray)`, which gives a color and how much of it is there. A drawing of the stage is a picture too, as large as the frame, with its middle at 0, 0. Give `bright: 1` for drawings.

```film label="Ridges in the haze, as drawings, over still water"
import { film, group, hours, linearGradient, Node, polyPath, rect, shader, type Vec } from 'vizmatic/stage'
import { coatFigure, farWorld, stillWater } from 'vizmatic/parts'

const ridge = (y: number, high: number, color: string, haze: string, seed: number) => {
    const line: Vec[] = Array.from({ length: 193 }, (_, i) => { const x = i * 10 - 960; return [x, y - high * (Math.sin(x / 290 + seed) + 0.5 * Math.sin(x / 117 + seed * 3) + 0.12 * Math.sin(x / 23 + seed) + 0.06 * Math.sin(x / 7))] })
    return group(rect(1, 1, { fill: null, stroke: null }), new Node(polyPath([...line, [960, 540], [-960, 540]], true)).fill(linearGradient([0, y - high], [0, 40], [[0, color], [0.5, color], [1, haze]])))
}

export default film({ fps: 30, bloom: 0 }, (s) => {
    const day = hours([[0, 'dawn'], [4, 'gold']], { seconds: 3 }), both = (dawn: string, gold: string, y: number, high: number, seed: number) => ({ dawn: ridge(y, high, dawn, '#b3a1a6', seed), gold: ridge(y, high, gold, '#c9ae84', seed) })
    s.add(shader({
        camera: (t) => ({ eye: [t * 0.4 - 1, -8, 1.6], target: [0, 4, 2] }), exposure: day.uniforms.exposure,
        parts: [farWorld({ light: day, world: stillWater({ light: day, swell: 0.1, fog: 0.25 }), bright: 1, layers: [{ at: 300, pictures: both('#86757f', '#a08a66', -90, 42, 2) }, { at: 90, pictures: both('#4f4650', '#5f5038', -24, 16, 5) }] }), coatFigure({ at: [{ at: [0.8, 0, 0], turn: 0.4 }] })],
    }))
    s.wait(6)
})
```

- `farWorld` has the `eye`, `lens`, `horizon` and `size` of the camera of the pictures. `horizon` is how far under the middle of its frame the horizon is, because a picture needs little under it.
- A picture of 8 bits keeps light up to `bright`, which is 2.4 in `farWorld.plate` and in `farWorld`. The sun is drawn over a layer that is farther than 1000 m, because no picture holds its light.
- With `world: stillWater({ light: day })` the pictures are behind that world, and in its mirror, which `ripple` breaks. Without one, there is a ground in haze under the sky of the hour. `rim` is the light of the sky on the edges of things.

## Trees, and very many of them

`cards` is up to 1,024 pictures that stand in the world and turn to the eye. `cards.trees` is a ready set: apple, oak, birch, poplar and fir. A sheet has no light in it. The film lights it, so one sheet is for each hour and each season.

```js
// trees.mjs, which the film and plates.mjs both import
import { cards } from 'vizmatic/parts'

export const trees = cards.trees({ kinds: ['apple', 'fir'] })
```

```js
// plates.mjs, which you run one time with: node plates.mjs
import { renderPlates } from 'vizmatic/stage/export'
import { trees } from './trees.mjs'

await renderPlates(new URL('./plates', import.meta.url), trees.plates)
```

```js
// film.mjs
import { film, hours, shader } from 'vizmatic/stage'
import { cards, farWorld } from 'vizmatic/parts'
import { trees } from './trees.mjs'

const day = hours([[0, { hour: 'dawn', fog: 0.15 }], [10, { hour: 'gold', fog: 0.15 }]]), year = cards.ring({ n: 366, radius: 24, jitter: 0.3 })
export default film({ fps: 30, bloom: 0.1 }, (s) => {
    s.add(shader({ camera: { eye: [0, -40, 26], target: [0, 0, 0] }, exposure: day.uniforms.exposure, parts: [farWorld({ light: day }), cards({ ...trees.from(new URL('./plates/', import.meta.url)), at: year.map((at, i) => ({ at, season: i / 366 })) })] }))
    s.wait(20)
})
```

- `at` is a list of points, or of cards: `{ at, high, kind, season, show, lit }`. A function gets the time. `cards.ring({ n, radius, middle, open, jitter })`, `cards.row({ n: [12, 4], gap: [3, 5], at })` and `cards.grove({ n, radius, clear })` make places. Up to 60 can be near one place.
- `season` is from 0 to 1, and goes on after 1: 0 is winter with snow, 0.25 blossom, 0.5 summer, 0.7 fruit, 0.85 red leaves. It is for all of them, or for one card. `season: { snow: 0.5, leaf: 0.2, hue: 1 }` of a card says it by hand, with `bloom` and `fruit` too. A fir is green all year.
- `high` is how high a tree is, a little more or less. Each one leans, and has its own trunk and width: `vary: 0` is as on the sheet. `wind: 1` moves them.
- `lamps: [{ at, color, reach }]` are the `lights` of a part, up to 8. They light the trees, the ground and the things. `lit` of a card is warm light on it alone.
- Before the sun, light comes through the leaves at the edge of a crown. Their shadows are their pictures along the sun. `shade: 0` is none, which saves up to 0.04 s. Trees have no shadows on each other, and they are not in mirrors. They stand upright and turn on the ground only, so from right above they lie outward: look from the side, or down by up to 45 degrees.
- They stand in the haze of the world. The hours have much of it: give `fog: 0.15` for trees that are clear at 30 meters. For snow on the ground, `ground` of `farWorld` can be a function of the time.
- A sheet is 2880 wide. For trees near the lens, draw it with `{ width: 5376 }`, and give `texels: 5376`. A frame of 1920 by 1080 in the middle of 366 trees is about 0.2 s, and 1,024 cost the same.
- A sheet of your own has the same layout: seven layers beside each other, which are wood, snow, leaves behind, in the middle and in front, blossom and fruit, and three trees above each other. A cell is 0.8 as wide as it is high, and the foot is at 0.97 of it. Red is the side that a place looks to, green how much sky it sees, blue a random number of the leaf, and the cover says where it is.

## Places

`at` says where a thing is: a point, a place, or a list of both. All of them share one program, so thirty blocks cost little more than one. `at` can be a function of the time.

```ts
import { film, shader, snap } from 'vizmatic/stage'
import { block, studio } from 'vizmatic/parts'

export default film({ bloom: 0 }, (s) => {
    const row = block({
        words: ['one', 'two', 'three'], edges: ['1', '2', '3'], edgeColor: '#1d3f8f',
        // The time, and the places of the row.
        at: (t, places) => places.map((place, i) => ({
            ...place,
            at: [place.at[0], place.at[1], 0.4 * (1 - snap(t, 0.3 * i))], // it falls into its place
            scale: t < 0.3 * i ? 0 : 1, // with 0 it is not there
            paint: snap(t, 1.5 + 0.2 * i), // the front edge gets its color
        })),
    })
    s.add(shader({ camera: { eye: [0.4, -1.7, 0.8], target: [0, 0, 0.1], lens: 2300 }, parts: [studio(), row] }))
    s.wait(4)
})
```

- A place is `{ at: [x, y, z], turn, lean, roll, scale }`. `turn` goes around the line that is up, against the clock from above. `lean` leans it to the y of its own, and `roll` to its x. Angles are in radians.
- A part can have more for each place, such as `word` and `paint` of a block, `swing` of a bell, and `look` and `walk` of a person.
- A part can have 1,024 places. Their order does not matter: places that are near each other are in one group, which has a bound.
- A part with up to 32 places has motion blur of them. With more, they are in a texture, which is read one time for each frame. All values of a picture have room for about 940 vectors, and a block takes 11 of them for each place: past that, the parts with the most places go to textures too, as long as the picture has one of its 16 free.
- `block(...).row` has the places of the row, and `block(...).widths` how wide each block is. Call a part with words inside of `film()`, because it measures them. A letter that the font does not have stops the film.

## Skins

A skin is what a thing is made of: its color, its relief, and how it mirrors. Any thing can wear any skin.

```film label="A bell of iron, and blocks of oak and of stone"
import { film, shader } from 'vizmatic/stage'
import { block, castBell, metalSkin, stoneSkin, studio, woodSkin } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.5 - t * 0.05, -2, 0.75], target: [0, 0.1, 0.16], lens: 2400, aperture: 0.008, focus: [0, -0.1, 0.12] }),
        parts: [
            studio(),
            block({ words: ['OAK'], skin: woodSkin(), at: [-0.22, -0.15, 0] }),
            block({ name: 'stone', words: ['STONE'], skin: stoneSkin({ block: 'one' }), at: [0.2, -0.2, 0] }),
            castBell({ words: ['FERRUM'], height: 0.36, skin: metalSkin({ kind: 'iron' }), at: [0, 0.25, 0] }),
        ],
    }))
    s.wait(3)
})
```

| Skin | What it is |
|---|---|
| `woodSkin({ kind, color, age, along, plank })` | `'oak'`, `'birch'`, `'weathered'` boards that are grey with age, and `'painted'` boards with paint that peels. It is cut from one trunk, so the sides and the ends of a thing fit. `along` is the way of the grain, and `plank` the width of a board. |
| `metalSkin({ kind, color, age, green, brush, along })` | `'bronze'`, `'brass'`, `'steel'`, `'lead'` and cast `'iron'`. `green` is the green of old bronze and brass, and `age` is the brown of bronze or the rust of iron. `along: 'turned'` has the lines of a lathe, around z. |
| `hotMetal({ heat, crust, skin })` | Metal that glows, from 0, which is cold, to 1, which is white, with a crust that cracks. A heat that moves past an end stays there. `skin` is the metal when it is cold. |
| `stoneSkin({ kind, color, mortar, block, joint, age, wet, lime })` | `'ashlar'`, which is cut stone, `'brick'`, `'concrete'` that was cast between boards, and glazed `'tile'`. Courses lie, and go around a corner. `block: 'one'` is one piece. |
| `paperSkin({ color, age, fibers })` | Paper with fibers and a tooth. |
| `burnEdge({ gone, way, from, mark, ember, skin })` | The edge of a fire on another skin: brown, black, and a line that glows. It is a front, a hole that grows, or the burn around the letters of a brand. |

- All skins have `size`, `seed` and `bump`: how large the pattern is, which piece of the material it is, and how much relief it has. With the defaults, 1 is the real size in meters. Each place of a thing has a piece of its own, and two things with the same skin have the same piece: give one of them another `seed`. In a film whose unit is a centimeter, give `size: 100`.
- Down is -z of the thing: rust, rain and dirt run there.
- What is finer than a pixel fades, so a far wall does not boil in a slow move of the camera.
- A metal is what it mirrors. What is round gets dark at its sides, as from the black cards of a photographer, so that it is metal also in a white room. In a dark world, give it a window.
- A thing that is hot or that burns lights nothing by itself. Give it a lamp in `lights`, or `glowOn`.

### A thing of your own with skins

`skin: oak` of a thing is the skin of all of it. `skins` are skins by their names, for a thing of more than one material. Each one is a function of its GLSL, `Surface oak(vec3 p, inout vec3 n)`, and what it gives can be changed.

```film label="A mallet with a head of brass and a handle of oak"
import { definePart, film, shader } from 'vizmatic/stage'
import { metalSkin, studio, woodSkin } from 'vizmatic/parts'

const mallet = definePart({
    name: 'mallet', kind: 'thing', bound: [[-0.12, -0.09, 0], [0.42, 0.09, 0.15]], at: [{ at: [-0.16, 0, 0], turn: 0.5 }],
    skins: { oak: woodSkin({ age: 0.6 }), brass: metalSkin({ kind: 'brass' }) },
    glsl: `
    vec2 map(vec3 p) {
        vec3 q = p - vec3(0.0, 0.0, 0.06);
        float head = sdRoundBox(q, vec3(0.055, 0.08, 0.06), 0.012), handle = sdCapsule(q, vec3(0.0), vec3(0.38, 0.0, 0.0), 0.021);
        return nearer(vec2(head, 0.0), vec2(handle, 1.0));
    }
    Surface skin(vec3 p, float id, inout vec3 n) {
        if (id < 0.5) return brass(p, n);
        Surface s = oak(p, n);
        s.rough *= 0.8; // from hands
        return s;
    }`,
})

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({ camera: (t) => ({ eye: [0.35 - t * 0.04, -1.1, 0.48], target: [0.02, 0.03, 0.05], lens: 2700, aperture: 0.004, focus: [-0.1, -0.05, 0.08] }), parts: [studio(), mallet] }))
    s.wait(3)
})
```

- Functions of a skin have its name in front: `wall_relief(p, n)` of `skins: { wall: stoneSkin() }` is how deep the face of the stone is under the form, for a side that looks to `n`. A `map` that adds it, near the surface only, has joints that throw shadows: `if (d < 0.02) d += wall_relief(p, n)`. Give it the side of the form, such as `vec3(0.0, -1.0, 0.0)` for a wall that looks to -y, and not a side with bumps. Give the skin `bump: 0.4` then, because the map has the relief too, and the part a `step` of 0.75.
- `burn_front(p)` of `skins: { burn: burnEdge({ way: [1, 0, 0], gone: (t) => -0.15 + 0.03 * t }) }` is how far the fire is from a place. `max(sheet, -burn_front(p))` cuts what is gone. With no `way`, it goes to the right. `gone: 0` is a front through the middle of the thing, so a sheet that is 0.3 wide starts to burn at -0.15 and is gone at 0.15. With `from`, `gone` is how large the hole is.
- `hot_glowing(heat)` of `skins: { hot: hotMetal() }` is the light of a heat, and `hot_heatAt(p)` how hot a place is.
- A world, air and a skin can have `skins` too. The same skin of many things is in the program one time.

### A skin in the GLSL of a film

A film with a light of its own takes skins in one line, with parts or with none: `skins: { oak: woodSkin() }` of `shader` is `Surface oak(inout Hit hit, Ray ray)`. It gives the surface at the hit, and turns the side of the hit by its relief.

```film label="A cylinder of steel on boards, in the light of a window"
import { film, shader } from 'vizmatic/stage'
import { metalSkin, woodSkin } from 'vizmatic/parts'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.3 - t * 0.04, -1.6, 0.62], target: [0, 0, 0.12], lens: 2500, aperture: 0.006, focus: [0, -0.12, 0.14] }),
        samples: { film: 16, most: 48 }, mostLight: 8,
        skins: { boards: woodSkin({ kind: 'weathered', plank: 0.12 }), steel: metalSkin({ kind: 'steel', along: 'turned' }) },
        glsl: `
        Window day() { return window(vec3(-0.9, 0.15, 0.75), vec3(0.15, 0.6, 0.0), vec3(0.0, 0.0, 0.6), vec3(6.4, 6.8, 7.4), vec2(2.0, 3.0), 0.04); }
        Window wall() { return window(vec3(0.9, -1.3, 0.5), vec3(0.5, 0.45, 0.0), vec3(0.0, 0.0, 0.8), vec3(1.5, 1.4, 1.25)); }
        vec2 map(vec3 p) { return nearer(vec2(p.z, 0.0), vec2(sdCylinder(p - vec3(0.0, 0.0, 0.13), 0.11, 0.115) - 0.015, 1.0)); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 8.0);
            if (!hit.found) return vec3(0.02);
            vec3 side = hit.n;
            Surface s;
            if (hit.id < 0.5) s = boards(hit, ray);
            else s = steel(hit, ray);
            float open = occlusion(hit.p, side, 0.15);
            // What is under the horizon of the steel is the light of the boards.
            vec3 below = vec3(0.22, 0.21, 0.19) * smoothstep(0.1, -0.2, reflect(ray.direction, hit.n).z) * s.metal;
            return windowShade(s, hit, ray, day()) * windowShadow(day(), hit.p + side * 0.002) + (windowShade(s, hit, ray, wall()) + s.color * (0.05 + below)) * open;
        }`,
    }))
    s.wait(3)
})
```

For a thing that moves, give the hit and the ray in its own space, and turn the side back: `Hit own = Hit(true, hit.t, toThing(hit.p), toThingWay(hit.n), 0.0); s = steel(own, Ray(toThing(ray.origin), toThingWay(ray.direction))); hit.n = fromThingWay(own.n);`. A skin looks to the eye along the ray.

## Air

Sparks, streams and swarms are points with depth. Things hide them, the lens puts them out of focus, and a fast one is a streak. They are a function of the time alone.

```film label="The value of one token goes to another one"
import { film, shader } from 'vizmatic/stage'
import { block, flyingDrops, stream, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.3 - t * 0.04, -2.3, 0.6], target: [0, 0, 0.2], lens: 2650, aperture: 0.01, focus: [0, 0, 0.2] }),
        parts: [
            studio({ light: 'evening', wall: '#4b4849', floor: '#3c393a', sun: 0.45 }),
            block({ words: ['rabbit', 'The'], ink: '#a3242c', at: [[-0.56, 0, 0], [0.56, 0, 0]] }),
            stream({ from: [-0.56, 0, 0.15], to: [0.56, 0, 0.15], values: [-0.12, -0.11, 0.22, 0.08], amount: 0.96, at: 0.5, arrive: 1.6, until: 3 }),
            flyingDrops({ kind: 'motes', from: [0, -0.3, 0.4], wide: [1, 0.8, 0.4] }),
        ],
    }))
    s.wait(4.4)
})
```

| Air | What it is |
|---|---|
| `stream({ from, to, path, amount, width, colors, values, at, arrive, until, bow, weave })` | Light that runs from one place to another one. `amount` is how wide it is, and a list is the share of each way. `values` are bands of threads: the color says the sign of a number, and the light how large it is. Its head is there at `arrive`, and from `until` on its tail leaves. Many points can come together in one, and one can go to many. |
| `swarm({ stops: [{ shape, arrive, leave, to, size, colors }] })` | Thousands of small things that go from one shape to the next one. A shape is a word, a drawing, points, or a function `(i, n)` that says the place of one of them, so that numbers become bars. |
| `flyingDrops({ kind, from, wide, at, until, reach, floor, wind })` | `'sparks'` and `'spray'` of a blow, `'crumbs'` that fall, `'embers'` that rise, `'snow'`, and `'motes'`, which are dust in the light. `from` can be a function of the time, for a hand that moves. `clock: (t) => Math.min(t, 4)` lets the snow stand still. |
| `dustPuffs({ kind, from, at, wide, reach, splinters })` | Dust of a blow: `'landing'` runs out from under a thing, `'break'` is a cloud with splinters, and `'step'` is the puff of a foot. `at` is one time, a time for each point, or many times at one point. |
| `smokeWisps({ from, at, until, height, wind })` | Thin smoke that folds while it rises, from up to 8 points. |
| `lightShafts({ kind, from, to, wide, panes, opened, strength, haze, shadows })` | Light that is seen in the air: `'room'` is the sun as the world has it, such as through the window of `studio`. `'window'`, `'leaves'` and `'door'` have a place of their own, and a door opens: `opened: (t) => t - 2`. `shadows: true` has the shadows of the things in it. |
| `lensBurst({ from, at, life, size, flare })` | What a lens does with a flash: a core, a glow in pixels of the stage, and thin flares. A thing before it hides it, so put it in front of the thing, and not in it. |

```film label="A stone lands in the light of a window"
import { film, shader } from 'vizmatic/stage'
import { block, dustPuffs, lightShafts, stoneSkin, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.75 - 0.05 * t, -2, 0.45], target: [0, 0, 0.2], lens: 2300 }),
        parts: [
            studio({ light: 'evening', wall: '#8a7d72', floor: '#796d63', sun: 0.8 }),
            lightShafts({ kind: 'window', from: [-1.4, 0.4, 1.4], to: [0, 0, 0] }),
            block({ words: ['STONE'], relief: 'carved', skin: stoneSkin({ block: 'one' }), at: (t) => [{ at: [0, 0, Math.max(0, 4.9 * (1 - t * t))], turn: 0.15 }] }),
            dustPuffs({ at: 1, wide: [0.17, 0.12, 0] }),
        ],
    }))
    s.wait(3)
})
```

`overlay` draws air over what is on the stage, with no scene. A point `[x, y]` is a place of the stage then, with y down, also for `floor`. With no places, snow and motes fill the whole stage, and the other ones are in its middle.

```ts
import { film, text } from 'vizmatic/stage'
import { flyingDrops, overlay, stream } from 'vizmatic/parts'

export default film({ background: '#12161f' }, (s) => {
    s.add(text('elephant', { size: 90 }).at(-520, 0), text('trunk', { size: 90 }).at(520, 0))
    s.add(overlay([stream({ from: [-300, 0], to: [390, 0], at: 0.4, arrive: 1.4 }), flyingDrops({ kind: 'sparks', from: [390, 0], at: 1.4 })]))
    s.wait(3)
})
```

- Sizes are pixels of the stage at the distance that is sharp, and a nearer point is larger. So sparks look the same in a scene of meters and in one of millimeters. `reach` of `flyingDrops` and `width` of `stream` are in units of the scene.
- Light shows best in a dim room. In a bright one it has its color and less glow: give it deep colors, such as `colors: ['#ff8a1f']`, and a swarm has `cover: 1` for paint. Over a bright page, take `overlay(parts, { over: 'light' })`.
- A `stream` lights what it goes by. `light: 0` switches that off.
- Dust and smoke have the light of the world. In a white room they are nearly as bright as the wall: give them a darker color, such as `colors: '#8a7c66'`.
- A picture with a light of its own has air in its `parts` too. Call `seen(hit, surface)` for what hides the points. A picture with no parts takes the points of a part: `points: stream().points`.
- On an Apple M5 Max, a frame of 1920 by 1080 takes 0.016 seconds more with a stream, 0.03 with one of 128 ways, 0.01 with a swarm of 7000, 0.007 with sparks or snow, 0.01 with dust or three places of smoke, 0.02 with shafts, 0.05 with leaves that fill the picture, and 0.01 with a flash. `shadows: true` of shafts with a person in them takes up to 0.2 seconds.

## A part of your own

A part is plain data. `definePart` of `vizmatic/stage` checks it. **All names at the top of its GLSL are its own:** functions, structs, constants, macros, uniforms, textures and random numbers. Two parts and the film can all have a `map`, a `SIZE` and a texture `word`.

```film label="Posts of a film, with a lamp on each of them, over still water"
import { definePart, film, shader } from 'vizmatic/stage'
import { stillWater } from 'vizmatic/parts'

const lamps = definePart({
    name: 'post', kind: 'thing', bound: [[-0.2, -0.2, -0.2], [0.2, 0.2, 1.5]],
    at: Array.from({ length: 9 }, (_, i) => ({ at: [i % 2 === 0 ? -1.2 : 1.3, i * 1.6, 0] as const, turn: i })),
    each: { high: [1, 1.1, 0.9, 1.05, 1, 0.95, 1.1, 1, 1] },
    lights: [{ at: [0, 0, 1.32], color: [1.8, 0.85, 0.3], reach: 6 }],
    glsl: `
    const float WIDE = 0.07;
    vec2 map(vec3 p) {
        float wood = sdCylinder(p - vec3(0.0, 0.0, 0.5 * high), WIDE, 0.5 * high + 0.1) - 0.01 - 0.008 * tile(p * vec3(6.0, 6.0, 1.5)).x;
        return nearer(vec2(wood, 0.0), vec2(sdSphere(p - vec3(0.0, 0.0, high + 0.2), 0.07), 1.0));
    }
    float shadowMap(vec3 p) { return sdCapsule(p, vec3(0.0), vec3(0.0, 0.0, high), WIDE); }
    Surface skin(vec3 p, float id, inout vec3 n) {
        if (id > 0.5) return Surface(vec3(0.0), 0.5, 0.0, vec3(3.2, 1.5, 0.5));
        float grain = tile(p * vec3(20.0, 20.0, 3.0), footprint(away) * 20.0).x;
        return surface(vec3(0.09, 0.07, 0.055) * (1.0 + grain), 0.8);
    }`,
})

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({ camera: (t) => ({ eye: [0.1, -5 + t * 0.3, 1.2], target: [0, 4, 0.6], lens: 1900, aperture: 0.02, focus: 7 }), parts: [stillWater({ light: 'night' }), lamps] }))
    s.wait(3)
})
```

| Kind | Must have | May have |
|---|---|---|
| `world` | `vec3 env(vec3 p, vec3 d, float rough)`, what a mirror of this roughness at `p` sees of the world in the direction `d`, and what a ray of the camera sees with 0. `vec3 toSun(vec3 p)`, `vec3 sun(vec3 p)`, `vec3 fill(vec3 p, vec3 n)`: the way to its sun, the light of it there, and the light from all around on a side. | `float meet(Ray r)`, where a ray meets its ground, or -1, with one of two: `Surface skin(vec3 p, float t, inout vec3 n)` for a floor or a wall, which is lit as a thing, or `vec3 ground(Ray r, float t, float open, out vec3 mirror, out float shine)` for water. It gives its own light, without its mirror, and says where its mirror looks and how strong it is: the picture adds what is there. `meet` also gets rays that go straight down from things, for the dark foot that a thing on a floor has in its own mirror. `vec4 air(Ray r, float t)`, the light of the air up to `t` in `rgb`, and what is left of the light behind it in `a`. `vec3 area(vec3 p, vec3 n, out vec3 to, out float far, out float soft)`, the light of a window before its shadow, and where that comes from. `vec3 lamps(vec3 p, vec3 n)`, light with no shadow. `vec3 sunColor()`, the light of a sun that comes through a window, with nothing in its way. |
| `thing` | `float map(vec3 p)`, the distance to it, or `vec2 map(vec3 p)` with a number of its material from 0 to 15 in y, or `bool meet(Ray r, inout Hit h)` with a formula. `Surface skin(vec3 p, float id, inout vec3 n)`. A `bound`. | `float shadowMap(vec3 p)`: a simpler form for shadows and contact shading. With `meet`, `float shadowRay(Ray r, float far, float soft)` returns the fraction of light blocked along the ray. Without a distance map, `float darkNear(vec3 p, vec3 n, float reach)` controls contact shading. `vec3 glowOn(vec3 p, vec3 n)`: light that it throws. |
| `skin` | `Surface skin(vec3 p, float id, inout vec3 n)`, for `skin` and `skins` of a thing, and for `skins` of a film. | |
| `air` | `vec4 through(Ray r, float t)`: the light of the air in `rgb`, and what is left of the light behind it in `a`. Or `points`, and `glsl: ''`. | `vec3 clear(Ray r, float t)`: what is left of each color of the light behind it, in place of `a`. It comes after `through` with the same ray. `vec3 glowOn(vec3 p, vec3 n)`: light that it throws on things and floors. A number under 0 is a shadow. It can ask for the light of the world: `vec3 worldSun(vec3 p)`, `vec3 worldSunColor(vec3 p)`, which is the sun with nothing in its way, `vec3 worldSunWay(vec3 p)`, the way to it, `vec3 worldFill(vec3 p, vec3 n)`, `vec3 worldEnv(vec3 p, vec3 d, float rough)`, what a mirror there sees of the world, and `vec4 worldAir(Ray r, float t)`, the haze of the world up to `t`. |
| `tool` | Functions for parts that have it in `needs`. | |

- A place `p` is in the space of the thing. `int nth` is the number of its place, `float away` how far the eye is, for `footprint(away)` and `fine(away, size)`, and `vec3 toEye` the way to the eye. `vec3 here` is the place in the world.
- `each` is a value for each place: a number, two to four numbers, or a color. It is a variable of that name in the GLSL.
- `skins` are skins that its GLSL calls, by their names: see [Skins](#a-thing-of-your-own-with-skins). `skin` is one skin for all of it, which takes the place of the skin in its GLSL.
- `lights: [{ at, color, reach, radius }]` are lamps that move with the place. `reach` is how far a lamp lights, and `radius` how large it is, for the edge of its shadows. Without one, it is a twentieth of `reach`. `uniforms`, `textures` and `points` are as in `shader`. The places do not move `points`.
- `bound` is a radius or two corners of a box. A tight one is faster. `bounds` is a box for each place. `steps` and `step` are for a `map` that is not quite a distance.
- `open(p, toLight)` and `open(p, toLight, far, soft)` say how much of a light comes to a place past all things. `contact(p, n)` is 0 in a corner and 1 in the open. `near(p)` is how near the next thing is, up to 1. A skin asks in the space of its thing. A `map` cannot ask, because the answer comes from it. A part cannot call `march`, `shadow` and `occlusion`, because they look at the one map of a film.
- A struct cannot have a field with the name of another thing of the part. A part cannot have a function or a value with the name of a function of GLSL, and a part or its names cannot be `gl`, `vz` or `film`.
- An error of the compiler names the part and its own line.

## A light of your own

With no `glsl`, the picture is what the parts give. A film can write `vec3 light(Ray ray)` and use them. It needs no world then.

```ts
import { film, shader } from 'vizmatic/stage'
import { castBell, studio } from 'vizmatic/parts'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0.4, -2.4, 0.6], target: [0, 0, 0.25], lens: 2500 },
        parts: [studio(), castBell({ height: 0.4, at: [[-0.4, 0, 0], [0.4, 0.1, 0]] })],
        uniforms: { flash: (t) => Math.max(0, 1 - Math.abs(t - 1) * 4) },
        glsl: `
        vec3 light(Ray ray) {
            vec3 c = see(ray);
            Hit hit = meetAll(ray, 20.0);
            // The second bell gets a rim of light.
            if (castBell_is(hit) && placeOf(hit) == 1) c += vec3(1.0, 0.6, 0.2) * flash * pow(1.0 - max(dot(hit.n, -ray.direction), 0.0), 3.0);
            return c;
        }`,
    }))
    s.wait(2)
})
```

- `vec3 see(Ray r)` is the picture of all parts. `Hit meetAll(Ray r, float far)` is the first thing on a ray, with no world. `vec3 lit(Hit h, Ray r)` is its light, with no air. `vec4 through(Ray r, float t)` is the air of the parts, and `vec3 beyond(Ray r, float t, vec3 c)` is the color `c` at the distance `t` as it is seen through all of it.
- `bool castBell_is(Hit h)` says if a hit is of that part, and `int placeOf(Hit h)` which place it is.
- Each function of a part is there with the name of the part in front: `castBell_profile(0.5)`. A second part with the same name is `castBell2`, or the next number that is free, so give it a `name`.

## What it costs

On an Apple M5 Max, a frame of 1920 by 1080 of a quiet room takes 0.04 seconds. It takes 0.01 seconds more with a panel of 768 lights, 0.05 with one of tiles, 0.09 with 96 things in rows, and 0.12 with 50,257 plates that fill the picture, or 0.17 where one of them is a high bar. A far world of three layers over still water takes 0.02 seconds more than the water. A function that says a value of 50,257 things takes 0.01 seconds of JavaScript. `hours` costs nothing.

On an Apple M5 Max, a frame of the examples of these parts takes 0.35 to 0.9 seconds at 1920 by 1080: the persons take the most. A tray of 200 blocks with raised words takes 0.9 seconds. Each thing is marched in its own bound only, so a thing does not slow down the others. What costs most is a `map` with much detail in shadows: give the thing a `shadowMap`.

- Put many things of one kind into one part with many places. Three parts of `coatFigure` are three programs in one, which takes the GPU some seconds more to compile.
- A GPU has 16 textures for one picture, and room for some values. The message for too many says how many each part has.
- Metal, and a floor with much gloss, look for other things in their mirror, so they cost about two times as much.
- A skin is cheap next to the form of a thing. A large thing near the eye takes 0.04 seconds in a plain color, 0.04 to 0.2 seconds in a skin, and 0.3 seconds in `woodSkin({ kind: 'painted' })`. The compiler takes 1.2 to 1.4 seconds one time for three skins in one picture, and 0.9 seconds for that picture in plain colors.
- `wall_relief(p, n)` in a `map` is called in each step of a ray, so call it near the surface only.

## Use them as a start

A part is a start, and the light of the film is yours. Give it colors, a place in the picture, and a lens. Two films with the same studio and the same camera look like one film.
