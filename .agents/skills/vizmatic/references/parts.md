# Parts: worlds, things, people and skins with no GLSL

`shader({ camera, parts: [world, thing, ...] })` puts parts from `vizmatic/parts` into one picture. They share light, shadows, mirrors and air, and do not know of each other. `vizmatic objects` lists them, and `--json` has notes: read them before you use one. The types have the options with their ranges and defaults, and a wrong option stops with what to give.

```ts
import { cameraPath, film, shader, snap } from 'vizmatic/stage'
import { block, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, shader: { grain: 0.04, vignette: 0.15 } }, (s) => {
    const words = block({
        words: ['Each', 'word', 'has', 'its', 'block'], edges: ['1', '2', '3', '4', '5'], edgeColor: '#1d3f8f',
        at: (t, row) => row.map((place, i) => ({ ...place, at: [place.at[0], place.at[1], 0.4 * (1 - snap(t, 0.2 * i))], scale: t < 0.2 * i ? 0 : 1, paint: snap(t, 1.6 + 0.2 * i) })),
    })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.6, -2.2, 0.86], target: [0.02, 0.12, 0.17], lens: 2500, aperture: 0.01, focus: [0, -0.05, 0.08] }], [5, { eye: [0.35, -1.95, 0.78], target: [0, 0.12, 0.16] }]]),
        parts: [studio({ light: 'day' }), words],
    }))
    s.wait(5)
})
```

- Worlds (one for each picture): `studio({ light: 'day' | 'evening', wall, floor, side, sun: 0 to 1, gloss, size })` is a bright product studio with a window at the side. `size: 3` is for a person. `stillWater({ light: 'white' | 'gold' | 'grey' | 'night', fog, swell, sun })` is water in fog that mirrors all.
- Things: `block({ words, edges, material: 'porcelain' | 'wood' | 'metal', relief: 'raised' | 'carved' | 'flat', slope, size, color, ink, edgeColor })`, `castBell({ words, height, green, heat })`. A person: `coatFigure({ at, head: 'hood' | 'hat' | 'hair', color, alive })`, from behind or from the side only.
- Skins are what things are made of: `woodSkin({ kind: 'oak' | 'birch' | 'weathered' | 'painted', along, plank, age })`, `metalSkin({ kind: 'bronze' | 'brass' | 'steel' | 'lead' | 'iron', green, age, brush, along: 'x' | 'y' | 'z' | 'turned' })`, `hotMetal({ heat, skin })`, `stoneSkin({ kind: 'ashlar' | 'brick' | 'concrete' | 'tile', block, wet, age, lime })`, `paperSkin({ color, age })`, `burnEdge({ gone, way | from | mark, skin })` (`gone: 0` is a front through the middle of the thing, and with no `way` it goes to the right). `block({ words, skin: woodSkin() })` and `castBell({ skin: metalSkin({ kind: 'iron' }) })` wear them, and so does a thing of your own. The first call with no options is right, and 1 is the real size in meters.
- `hours([[0, 'night'], [8, 'dawn'], [20, { hour: 'day', fog: 1 }]])` of `vizmatic/stage` is the light of a film over its time: `light: day` of `studio`, `stillWater`, `farWorld` and `tabletop`, and `exposure: day.uniforms.exposure`. Never write a second list of times for the light.
- Numbers: `cellColor` is the one color of a number (warm is plus, cool is minus, brighter is larger), `heatmap(rows, { colors: cellColor.ramp(), domain: [-1, 1] })` the flat one, and `cellPanel({ values, kind: 'lights' | 'tiles' | 'print' })` a panel in space. `cellColor.glsl()` is for GLSL of your own.
- True scale: `thingGrid({ count: 50257, pitch, high, lit, tone, there, shape })` is very many of one thing. Give lists for what does not move.
- Use `signs({ words, at })` for up to 256 labeled boxes, sheets, balls or posts. List every `word` and second `line` in `words`. Matching signs share a letter size by default. Keep array indices stable when animating `at`, and hide signs with `show: 0` so the other labels keep their size.
- Glass: `glass({ shape: 'block' | 'ring', words, at: (t) => [{ at, size, color, lit, fill, run, cells, word }] })` is plates, blocks and rings with a light that fills them or runs in them. It shows best in a dim room with `bloom: 0.15`. `splinters({ of: piece, at: 3.2, back: 6, floor: 0, from })` is a piece that cracks, breaks and comes back, in place of `glass`.
- Arithmetic is events and not lines of text: `const m = sums({ unit })`, then `m.product(1.3, 6.6, { time, is: 8.6 })`, `m.bar`, `m.join`, `m.take`, `m.pour`, `m.share`, `m.percent`, `m.compare`, and `glass({ words: m.words, at: m.pieces })`. What is drawn has the size of its number, and a false `is` stops the film.
- What is far is pictures: `const lake = farWorld.landscape({ hours: day, town: true, seed, gap, season })` is a lake between woods and hills for all hours. `renderPlates(folder, lake.plates)` of `vizmatic/stage/export` draws it one time, in a script and not in the film, and `farWorld(lake.from(folder))` is the world. Pictures of your own: `farWorld.plate({ camera, glsl })`. Do not march a far town or a wood in each frame.
- Trees: `const trees = cards.trees({ kinds: ['apple', 'oak', 'birch', 'poplar', 'fir'] })`, `renderPlates(folder, trees.plates)` in a script, and `cards({ ...trees.from(folder), at: cards.ring({ n: 366, radius: 24 }), season, lamps })` in the list of parts. `season` from 0 to 1 is for all or for each card (0 snow, 0.25 blossom, 0.5 summer, 0.7 fruit, 0.85 red). One sheet is for all hours. Give the hours `fog: 0.15`, or trees at 20 m are in a veil. `cards.row` and `cards.grove` make other places.
- Air is what flies, hidden by things and lit by its own light. `stream({ from, to, amount: 0.96, values, at, arrive, until })` is light that runs from one place to another one, as wide as a number, in the colors of values: also many to one (`from: [...]`), one to many with shares (`amount: [0.99, 0.01]`), or along `path`. `swarm({ stops: [{ shape: 'key' }, { shape: 'value', arrive: 3 }] })` turns one shape into another one: words, drawings, points, or `(i, n) => place`. `flyingDrops({ kind: 'sparks' | 'embers' | 'spray' | 'crumbs' | 'snow' | 'motes', from, wide, at, until, reach, floor })`. `dustPuffs({ kind: 'landing' | 'break' | 'step', from, at, wide })` is dust of a blow, with splinters for a break. `smokeWisps({ from, height })` is thin smoke. `lightShafts()` is the sun of the room in the air, and `lightShafts({ kind: 'window' | 'leaves' | 'door', from, to, opened: (t) => t - 2 })` a beam (`shadows: true` costs up to 0.2 s with a person in it). `lensBurst({ from, at })` is a flash with flares, in front of a thing and not in it: with sparks at the same time it is a hit. In a white room give dust and smoke a darker `colors`. Put one of them into each shot, so that something small moves in depth. `s.add(overlay([stream({ from: [x, y], to: [x, y] })]))` draws them over the stage, and `{ over: 'light' }` over a bright page. With no places, snow over the stage fills all of it. In a bright room, give light deep `colors`. Each takes 0.003 to 0.05 s of a frame.
- Units are meters and z is up. Blocks and bells look to -y, to the camera. A person looks to +y, away from it. Stand them around 0, 0, 0: the sun of a studio comes there.
- `at` is a point, a place `{ at, turn, lean, roll, scale }`, a list of both, or a function of the time that gives one of these. With `scale: 0` a thing is not there. A place of a block also has `word`, `edge`, `width`, `relief`, `paint`, `glow`, `color`, `ink`, `edgeColor`. A bell has `word`, `swing`, `green`, `heat`. A person has `look`, `weight`, `walk`, `step`, `reach`, `color`, `head`.
- Many of one kind are one part with many places. Give two parts of one kind a `name` when the film calls their functions.
- Call a part with words inside of `film()`. `block(...).row` and `block(...).widths` are its places and widths.
- A part is a start. Choose the colors, the lens and the place in the picture for your film, or it looks like each other film with that part.

A part of your own is plain data. `definePart` is in `vizmatic/stage`. All names in its GLSL are its own, also apart from those of the film:

```ts
import { definePart, film, shader } from 'vizmatic/stage'
import { studio } from 'vizmatic/parts'

const coins = definePart({
    name: 'coin', kind: 'thing', bound: [[-0.06, -0.06, -0.01], [0.06, 0.06, 0.02]],
    at: Array.from({ length: 7 }, (_, i) => ({ at: [0.02 * Math.sin(i * 2), 0, 0.011 * i + 0.006] as const, turn: i })),
    each: { worn: [0.1, 0.6, 0.3, 0.8, 0.2, 0.5, 0.4] }, // float worn in the GLSL
    glsl: `
    float map(vec3 p) { return sdCylinder(p, 0.048, 0.004) - 0.0012 - 0.0006 * smoothstep(0.002, 0.0, abs(length(p.xy) - 0.042)); }
    Surface skin(vec3 p, float id, inout vec3 n) { return surface(vec3(0.85, 0.6, 0.25) * (1.0 - 0.4 * worn), 0.2 + 0.3 * worn + 0.1 * tile(p * 60.0, footprint(away) * 60.0).x, 1.0); }`,
})

export default film({ bloom: 0 }, (s) => {
    s.add(shader({ camera: { eye: [0.1, -0.7, 0.3], target: [0, 0, 0.04], lens: 2600, aperture: 0.004 }, parts: [studio({ size: 0.4 }), coins] }))
    s.wait(2)
})
```

- A thing has `float map(vec3 p)` (or `vec2 map`, with a number of its material in y, or `bool meet(Ray r, inout Hit h)`), `Surface skin(vec3 p, float id, inout vec3 n)` and a `bound`. `float shadowMap(vec3 p)` is a simple form for shadows: give one when the map has detail. `int nth` is the place, `away` how far the eye is, `here` the place in the world. `lights: [{ at, color, reach, radius }]` are lamps that move with it.
- A world has `env(p, d, rough)`, `toSun(p)`, `sun(p)`, `fill(p, n)`, and may have `meet(Ray)` with `skin` or `ground`, `vec4 air(Ray r, float t)`, `area`, `lamps`. `ground` gives its light without its mirror. Kinds `skin`, `air` (`vec4 through(Ray r, float t)`) and `tool` are there too. The guide "Parts" has all of it.
- A thing wears skins by their names: `skins: { oak: woodSkin(), brass: metalSkin({ kind: 'brass' }) }` gives its GLSL `Surface oak(vec3 p, inout vec3 n)`, as in `Surface skin(vec3 p, float id, inout vec3 n) { if (id < 0.5) return brass(p, n); return oak(p, n); }`. `skin: woodSkin()` is one skin for all of it. `wall_relief(p, n)` of a `stoneSkin` named `wall` is how deep its face is, for the map: `if (d < 0.02) d += wall_relief(p, n)` with `bump: 0.4`. `max(sheet, -burn_front(p))` cuts what a `burnEdge` named `burn` ate.
- A film with a light of its own, with parts or with none, takes skins too: `shader({ camera, skins: { oak: woodSkin() }, glsl })` is `Surface s = oak(hit, ray);`, which also turns `hit.n`. For a thing that moves, give it the hit and the ray in the space of the thing.
- A metal is what it mirrors: in a dark world give it a window or a bright wall. What is hot or burns lights nothing by itself: give the thing `lights` or `vec3 glowOn(vec3 p, vec3 n)`.
- A part cannot call `march`, `shadow` and `occlusion`. A skin calls `open(p, toLight)`, `contact(p, n)` and `near(p)`, in its own space.
- A film can write `vec3 light(Ray ray)` in `glsl` and call `see(ray)`, `meetAll(ray, far)`, `lit(hit, ray)`, `<part>_is(hit)`, `placeOf(hit)` and `<part>_<function>`.
