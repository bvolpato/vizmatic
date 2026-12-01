---
title: Explainers on a table
nav: Explainers on a table
section: Motion
order: 5.7
description: Plain things in stage pixels, with one state and two views. A flat view to test what a film teaches, and a solid view with light, depth and a camera for the film.
---

## A first table

`tabletop` is for a film that explains how something works: text is cut into blocks, a number is looked up, values go through a layer. The film says what is on the table at each time, as plain data. The library draws it.

```film label="A sentence is cut into blocks, and each block gets a number"
import { film, snap } from 'vizmatic/stage'
import { tabletop, type TableThing } from 'vizmatic/tabletop'

export default film({ fps: 30, bloom: 0 }, (s) => {
    tabletop(s, {
        things: (t, { row, cut, go }): TableThing[] => [
            { kind: 'heading', step: 1, text: 'Cut the text' },
            ...cut(
                row(['The', 'cat', 'sat', '.'].map((text, i) => ({ text, num: ['464', '3797', '3332', '13'][i]!, painted: go(2.6 + i * 0.25) }))),
                (i) => snap(t, 0.8 + i * 0.4),
            ),
            { kind: 'label', text: 'token', means: 'a piece of text that has one number', y: 280, on: 2.4 },
        ],
    })
    s.wait(5)
})
```

`tabletop` puts itself on the stage. Import it from `vizmatic/tabletop`. Set `bloom: 0` in `film`: the picture has its own glare. With the type `TableThing[]` on the function, the compiler finds an option that a kind does not have.

There are two views of the same state. Places are stage pixels from the middle of the frame, with y down.

- The flat view draws marks on the CPU. It is for the first test: does a viewer understand the film?
- The solid view is a picture of a GPU: things with weight, light, shadows, depth of field and motion blur. It is the default.

```bash
VIZMATIC_TABLETOP=flat npx vizmatic film my-film.ts --every 2 --sheet
VIZMATIC_TABLETOP=flat npx vizmatic check my-film.ts
npx vizmatic film my-film.ts --frame 4 --out stills
```

`view: 'flat'` in the options does the same for one table. A build with the variable is another build: its record has it.

Both views have one layout. The flat view shows it from above. So does the shot `wide` of the solid view, within 8 pixels, but for what is high: a store of glass is wider by its walls, and a level of a tower has its upper side behind the next one. In the default shot and in low shots the camera sees the same table from a chair: what is far is lower in the frame and smaller, and things stand. `tabletop(...)` returns `box(id, t)`, the place of a thing on the picture of its own view.

## Things

A thing is an object with a `kind`. All things have these options.

| Option | What it does |
|---|---|
| `id` | Its name, for `to`, `from`, `of` and for borders. It defaults to the text. |
| `x`, `y` | The middle of it, in stage pixels. Both default to 0. |
| `on`, `off` | When it comes and goes, in seconds of the film. Without them, it is there for the time of its picture. |
| `come` | `'land'`, `'fade'`, `'grow'` or `'cut'`. Each kind has a good default. |
| `show`, `layer`, `lift` | How much of it is there, what is drawn over what, and how far it is over its place. |
| `stand` | It stands upright, as a wall: a plate, a card, a paper, a row, a table, tiles, a vector. A label stands as letters. |

| Kind | What it is | Its options |
|---|---|---|
| `block` | A word on the face, and a number on the front edge. | `text`, `num`, `size`, `w`, `h`, `edge`, `painted` (how much of the edge, from the left), `lit`, `dot` (a dot before the word), `ink`, `color`, `scale`, `textAt`, `joinLeft`, `joinRight` |
| `plate` | A number, or a short word, on a plate of its own. | `text`, `size`, `w`, `h`, `dim`, `scale` |
| `label` | Words. | `text`, `means` (a definition in 14 words or less), `to` (a thin line to a thing), `size`, `ink`, `align`, `weight`, `width`, `strike`, `over` (it lies on the picture) |
| `heading` | Raised letters at the top left. | `text`, `step`, `size`, `ink`, `align` |
| `card`, `paper` | A sheet for what stands on it, and a document. | `w`, `h`, `text`, `size`, `align`, `ink`, `lit`. A card has `round`, `dark` and `color`, and a paper has `lines` |
| `bracket` | A bracket over things, or under them with `down`. | `of` (ids), `w`, `text`, `size`, `ink`, `gap`, `down` |
| `arrow` | A line with a tip. | `from`, `to` (ids or places), `tip`, `dash`, `width`, `ink`, `drawn` |
| `ring` | A ring around a thing. | `of`, `w`, `h`, `round`, `gap`, `width`, `ink` |
| `mark` | A sign. | `of`: `'check'`, `'cross'`, `'plus'` or `'equals'`, `size`, `ink` |
| `row`, `table` | A key and its cells. A cell that is not known yet is `null`, and it is empty. | `row`, `out`, `lit`, `h` for a row, and `rows`, `head`, `find`, `found`, `lit`, `pitch` for a table. Both have `w`, `size` and `keyWidth` |
| `many` | Very many rows or plates, into the depth. `at` is the row that is here. | `cell` (what cell i says), `rows`, `at`, `first`, `last`, `find`, `found`, `of`, `cols`, `w`, `h`, `pitch`, `size`, `keyWidth` |
| `bars` | Values with names on one base. They stand, or lie with `way: 'right'`. | `values` (`name`, `value`, `text`, `ink`, `lit`), `unit`, `digits`, `max`, `grown`, `w`, `h`, `way`, `size`, `ink` |
| `vector` | A list of numbers as cells: warm is plus, cool is minus, and brighter is larger. | `values`, `digits` (prints the numbers), `cols`, `way`, `max`, `filled`, `w`, `h`, `size` |
| `beam` | Light from a thing to a thing, as wide as its `value`. | `from`, `to`, `value`, `width`, `bend`, `drawn`, `ink` |
| `layer` | A slab over the table that things go through. | `text`, `w`, `h`, `size`, `align`, `warm`, `lit` |
| `tower` | Levels that stand on each other. The first one is the lowest. | `levels` (`text`, `num`, `lit`, `warm`, `color`), `w`, `high`, `gap`, `spread`, `deep`, `size`, `align` |
| `store` | Glass, with the things in it. | `w`, `h`, `high`, `text`, `size`, `lit` |
| `model` | The machine: a dark slab. `open` is a tray for things. | `text`, `textAt`, `w`, `h`, `high`, `size`, `slots`, `open`, `warm` |
| `counter` | A number with its unit. | `value`, `unit`, `digits`, `places`, `text`, `size` |
| `tiles` | Many small things, each in a state. | `n`, `cols`, `tone` (the state of tile i), `pitch`, `size`, `drop` |
| `socket` | An empty place that waits. | `w`, `h`, `text`, `size`, `ink`, `lit` |
| `solid` | A thing of the film, from [parts](#a-thing-of-your-own). | `of`, `unit`, `turn` |

A part of a thing has an id too: `table.2`, `bars.0`, `tower.1` and `vector.3`. A thing that others go to comes before them in the list, and is there as long as they are. An arrow, a ring and a label find a level of a tower, a bar or a row of a wall where it stands, in each shot.

```ts
import { film } from 'vizmatic/stage'
import { tabletop, type TableThing } from 'vizmatic/tabletop'

export default film({ bloom: 0 }, (s) => {
    tabletop(s, {
        things: (t, { go }): TableThing[] => [
            { kind: 'table', id: 'list', x: -480, y: 40, rows: [['3796', 'cow'], ['3797', 'cat'], ['3798', 'car']], find: 1, found: go(1) },
            { kind: 'vector', id: 'v', x: 420, y: -120, values: [0.8, -0.3, 0.1, -0.9], digits: 1, on: 2 },
            { kind: 'beam', from: 'list.1', to: 'v', value: 0.7, on: 2.6 },
            { kind: 'bars', x: 420, y: 300, w: 560, h: 220, unit: '%', values: [{ name: 'mat', value: 62 }, { name: 'bed', value: 24 }], on: 4 },
        ],
    })
    s.wait(8)
})
```

`things` is a list, or a function of the time. The function gets a kit for this time:

- `go(at, seconds)` is 0 and then 1, with rest at both ends. `there(on, off)` is 1 between two times. `snap(at)` is a thing with weight that comes to its place. `keys(0, [2, 300], [5, -200])` is a value that goes from one to the next.
- `row(cells, { y, gap, on, each })` puts blocks or plates side by side. A row that is too wide gets smaller.
- `cut(cells, (i) => open)` is a row that is one body, and is cut. `wide(text, size)` measures a text, and `mix(a, b, share)` is between two values.

A number that counts is a text that changes: `{ kind: 'label', id: 'sum', text: value.toFixed(2) }`. Give it an `id`. So is a text that is typed.

A wall of very many rows says what each of them says. Rows that a viewer can read have their own words. What is far, and what runs fast, shows words that are known:

```ts
import { film } from 'vizmatic/stage'
import { tabletop, type TableThing } from 'vizmatic/tabletop'

const WORDS = ['cow', 'cat', 'car', 'cap', 'cup']

export default film({ bloom: 0 }, (s) => {
    tabletop(s, { things: (t, { keys, go }): TableThing[] => [{ kind: 'many', y: 260, rows: 50257, cell: (row) => [String(row), WORDS[row % 5]!], at: keys(0, [1, 3797, 2.5]), find: 3797, found: go(4) }] })
    s.wait(6)
})
```

## Pictures and the camera

A film has pictures, one after the other. Each one has its own things. A thing with the same id in both stays on the screen.

```ts
import { film } from 'vizmatic/stage'
import { tabletop } from 'vizmatic/tabletop'

export default film({ bloom: 0 }, (s) => {
    tabletop(s, {
        strip: { parts: ['text', 'numbers', 'model'], at: [0.5, 5, 10] },
        pictures: [
            {
                things: [{ kind: 'block', text: 'cat', num: '3797', size: 150 }],
                camera: [{}, { at: 2, shot: 'macro', of: 'cat' }],
            },
            { at: 5, by: 'along', things: [{ kind: 'table', id: 'list', rows: [['3796', 'cow'], ['3797', 'cat']] }] },
            { at: 10, by: 'in', from: 'list.1', things: [{ kind: 'model', id: 'model', text: 'AI model', y: 120 }, { kind: 'plate', text: '3797', y: -200 }] },
        ],
        spotlight: [[11, 'model'], [13, null]],
    })
    s.wait(15)
})
```

`by` says how the camera comes to a picture: `'along'` goes on to the next place of the table, `'in'` goes into a thing (`from` in the old picture, `to` in the new one), `'out'` comes out of it, and `'cut'` cuts. A border takes 0.95 seconds.

`camera` has the shots of a picture. The first one is there from its start, and the camera goes to the next ones at their times.

| Shot | What it is |
|---|---|
| `table` | The whole picture from a chair: the far edge and the room are behind the things. The default. |
| `wide` | The whole picture from above, for much text. There the layout is that of the flat view. |
| `near`, `macro` | A thing fills a half of the frame, or nearly all of it with little depth. |
| `low`, `level` | Along the table, and as low as the things. |
| `over`, `into` | Straight down, and so near that the thing is larger than the frame. |

A shot has `at`, `of` (what it looks at), `seconds` (how long the way takes, and 0 is a cut), `to` (the camera goes on to here), `focus` (what is sharp), `turn` (how far it goes around, in radians), `zoom` and `open` (how little depth is sharp). `pose` is a camera of your own, in hundreds of stage pixels with z up.

In the low shots, what stands is upright in the picture, and labels, cards and plates rise from the table and look to the camera. Leave more room between the rows of a layout than in the flat view: the table is seen from its side, and blocks hide what lies behind them. The check finds it.

`spotlight` lets the light and the focus go to what is named: `[[5.2, 'cat'], [7.1, ['a', 'b']], [9, null]]`. The rest goes down, and `null` is all.

## Materials, themes and places

Three options go together in any way.

| Option | What it is | Values |
|---|---|---|
| `materials` | What the things are made of, and a font. | `'porcelain'`, `'letterpress'` |
| `theme` | What each color means, the same in all materials. | `'signal'`: text is red, a number of the machine is cobalt, a share is amber. `'warm'`: oxblood, brass, copper |
| `place` | The ground, the light, and what is around. | `'daylight'`: a studio by a window. `'workbench'`: slate under a warm lamp. `'nightHall'`: a dark hall with mist |

`light` is the light of a place by its name, or names with their times. `daylight` has `noon`, `morning`, `afternoon`, `gold`, `dusk`, `night` and `open`, `workbench` has `lamp`, `late` and `window`, and `nightHall` has `moon`, `machine` and `dawn`. Between two lights the film takes 2.4 seconds.

The font is `font` of the table, then that of the film, and then that of the materials. An `ink` is a role (`'plain'`, `'quiet'`, `'word'`, `'number'`, `'share'`, `'accent'`), so that one color means one thing, or a color of the stage. Materials, a theme and a place are data: copy one and change it.

```ts
import { film } from 'vizmatic/stage'
import { letterpress, signal, tabletop } from 'vizmatic/tabletop'

export default film({ bloom: 0 }, (s) => {
    tabletop(s, {
        materials: { ...letterpress, font: 'sans' }, theme: { ...signal, lit: '#7bd88f' }, place: 'daylight', light: [[0, 'morning'], [10, 'noon'], [20, 'gold']],
        things: [{ kind: 'block', text: 'cat', num: '3797' }],
    })
    s.wait(24)
})
```

`light` can be the [hours](parts.md#the-hours-of-a-film) of the film too, `light: hours([[0, 'day'], [20, 'night']])`, so that the table and the world around it have one light.

## A place of your own

A place is a ground, lights, and GLSL for what is around. The things, the labels, the camera, the guards and the flat view stay as they are. Each function can be left out.

| Function | What it is |
|---|---|
| `vec3 placeSky(vec3 p, vec3 d, float rough)` | What is seen from `p` in the direction `d` where nothing is, also in a mirror of this roughness. |
| `float placeSun(vec3 p)` | How much of the sun comes to a place, from 0 to 1. |
| `float placeGround(vec3 p)`, `Surface placeFloor(vec3 p, inout vec3 n, float wide)` | The ground as a distance, and its surface. Where the things are, it is at z = 0. |
| `float placeMap(vec3 p)`, `Surface placeSkin(vec3 p, inout vec3 n, float wide)` | What stands around, as a distance, and what it is made of. Give `boxes` around it: what is outside of them is not looked at. |
| `vec4 placeCards(vec3 p, vec3 d, float t)` | Flat pictures far behind or near the lens, nearer than `t`: they cost nearly nothing. |
| `vec4 placeAir(vec3 p, vec3 d, float t)` | The light of the air in `rgb`, and what is left of the light behind it in `a`. |

Units are hundreds of stage pixels, x goes to the right, y away from us, and z up. The camera is at y under -10 and goes around, so let nothing stand between it and the things. The GLSL has `toSun`, `SUN`, `SKY`, `ROOM`, `LAMP`, `lampAt` and `pool` from the light of the moment, `time`, and the library of [GLSL](shaders.html).

```film label="A word on a meadow of sand under a dusk sky"
import { film } from 'vizmatic/stage'
import { tabletop, type TablePlace } from 'vizmatic/tabletop'

const desert: TablePlace = {
    name: 'desert', pale: false, ground: { color: '#8a6a4c', grain: 'plaster', rough: 1, gloss: 0 },
    lights: { dusk: { sun: [0.8, 0.42, 0.24], light: [4.2, 2.1, 1.0], sky: [0.10, 0.14, 0.28], room: [0.34, 0.36, 0.48], dark: 0.6, glow: 1.4 } },
    glsl: `
    float placeGround(vec3 p) { return p.z - 0.8 * smoothstep(8.0, 22.0, abs(p.y) + 0.4 * abs(p.x)) * (1.0 + sin(p.x * 0.22 + p.y * 0.3)); }
    Surface placeFloor(vec3 p, inout vec3 n, float wide) { float r = sin(p.y * 9.0 + 2.0 * tile(p * 0.3).x * 6.0); n = normalize(n + vec3(0.0, 0.10 * cos(p.y * 9.0 + 12.0 * tile(p * 0.3).x), 0.0)); return surface(vec3(0.46, 0.30, 0.17) * (1.0 + 0.06 * r), 1.0); }
    vec3 placeSky(vec3 p, vec3 d, float rough) { float h = max(d.z, 0.0); return mix(SUN * 0.34, SKY * 2.2, smoothstep(0.0, 0.45, h)) + SUN * 2.0 * smoothstep(0.9985, 0.9995, dot(d, toSun)) + SUN * 0.3 * exp(-acos(clamp(dot(d, toSun), -1.0, 1.0)) * 6.0); }
    vec4 placeAir(vec3 p, vec3 d, float t) { float a = 1.0 - exp(-max(t - 46.0, 0.0) * 0.012); return vec4(SUN * 0.22 * a, 1.0 - a); }`,
    film: { exposure: 0.9, vignette: 0.25, grain: 0.03, glare: 0.06 },
}

export default film({ fps: 30, bloom: 0 }, (s) => {
    tabletop(s, {
        place: desert,
        things: [{ kind: 'block', text: 'loss', num: '0.31', x: -340 }, { kind: 'tower', levels: ['layer 1', 'layer 2', 'layer 3'], x: 300, w: 520 }],
    })
    s.wait(4)
})
```

## A thing of your own

`solids` takes a thing from [parts](parts.html), or one that you define. It is in the light of the table. `size` is its box on the picture, and `unit` how many pixels one unit of the part is. `bound` of a part is the box that it is in, so it has all of the thing.

```ts
import { definePart, film } from 'vizmatic/stage'
import { castBell } from 'vizmatic/parts'
import { tabletop } from 'vizmatic/tabletop'

export default film({ bloom: 0 }, (s) => {
    tabletop(s, {
        solids: {
            bell: { size: [200, 260], unit: 200, part: (at) => castBell({ at, height: 1 }) },
            ball: { size: [160, 160], part: (at) => definePart({ name: 'ball', kind: 'thing', at, bound: [[-0.6, -0.6, 0], [0.6, 0.6, 1.2]], glsl: 'float map(vec3 p) { return sdSphere(p - vec3(0.0, 0.0, 0.6), 0.6); } Surface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.6, 0.05, 0.04), 0.2); }' }) },
        },
        things: [{ kind: 'solid', of: 'bell', x: -200 }, { kind: 'solid', of: 'ball', x: 200, y: 60 }],
    })
    s.wait(3)
})
```

## What the check says

`vizmatic check` reports these as `film.tabletop`, about the view that it draws. They are measured in space, as the camera sees the things.

- A thing that is there for less than four frames at 30 a second, or is gone for less.
- A text that can be read for less than two seconds. Frames in which the camera moves fast, or the text is out of focus or of the frame, do not count.
- A text under 44 pixels, and a text of a block, a plate or a row under 30. A text that is large enough, and that a shot makes small, is a note: the check prints it, and it stops nothing. Under 30 pixels on the picture it is an error.
- More than 12 words of text at one time. The words of blocks, tables and bars are not counted, and a definition is not. A definition has 14 words at the most.
- Two texts that are on each other, a text that something covers or a line crosses, and a text that is wider than what it is on. A beam over a text is a note.
- A text out of the part of the frame that can be read: 912 pixels to each side, and 448 down. `safe` changes it.
- A character that the font does not have.
- A text whose contrast with what is behind it is under 4.5, measured on the picture. Each text is looked at each half second, where something changed. The soft edges of small letters are allowed for. What is not in the spotlight is dark on purpose, and is not reported. This one needs a GPU.

## What it costs

On an Apple M5 Max with other work, a frame of the solid view at 1920 by 1080 takes about 0.3 seconds in `high` and in `master`, and 0.05 seconds in `draft`. The frame waits for the GPU, and these take the time: the mirror of the ground (a third), what stands around, and noise, because a part of the picture with much noise gets more samples. `wide` is the cheapest shot, and the flat view takes 15 milliseconds on the CPU.

A draft for the first viewers has the same layout. A frame takes 0.02 seconds, so one second of it takes a thirtieth of the time of one second of the movie:

```bash
npx vizmatic film my-film.ts --quality draft --width 960 --fps 15 --out draft
```

`samples: { film: 8 }` makes a frame faster, and `place: { ...daylight, mirror: 0 }` has no mirror.

## A narrated film

Times are seconds of the film, so they come from the voice: `clockOf(timing)`. Write the table one time, and give it to each scene with `on` and `off`: the window of the scene. With `sceneFade: 'cut'`, one table goes on where the other one ends, and nobody sees the border.

```ts
import { clockOf, narrated, type SceneFunction, type TimingFile } from 'vizmatic/stage'
import { tabletop, type TabletopOptions } from 'vizmatic/tabletop'

declare const timing: TimingFile // import timing from './timing.json'
const { scene, word } = clockOf(timing)

const table: TabletopOptions = {
    strip: { parts: ['cut', 'number'], at: [scene('cut').start, scene('number').start] },
    pictures: [
        { things: (t, { row, cut, go }) => cut(row(['The', 'cat', 'sat']), () => go(word('cut', 0, 'cut'))) },
        { at: scene('number').start, by: 'along', things: [{ kind: 'table', id: 'list', rows: [['3797', 'cat'], ['3332', 'sat']] }] },
    ],
}
const part: SceneFunction = (s, c) => { tabletop(s, { ...table, on: c.window.from, off: c.window.to }) }

export default narrated({ title: 'Tokens', timing, bloom: 0, sceneFade: 'cut', scenes: { cut: part, number: part } })
```

With another `sceneFade`, a scene leaves in some time after its window: give `off: c.window.to + 0.6`.
