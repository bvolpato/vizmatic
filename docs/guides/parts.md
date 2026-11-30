---
title: Parts
nav: Parts
section: Motion
order: 5.5
description: Worlds, things and people for a picture from GLSL, with no GLSL of your own. They do not know of each other, and they share light, shadows, mirrors and air. A film can write its own.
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
| `block({ words, edges, material, relief, at, ... })` | Blocks of porcelain, wood or metal with a raised or carved word on the face, and a second line on the front edge: tokens, cards, keys, labels. |
| `castBell({ words, at, height, green, heat, ... })` | Bells of bronze with a raised word, from new to green. They stand, hang and swing. With no turn, bells and blocks look to -y, to the camera. |
| `coatFigure({ at, color, head, alive, wind, ... })` | A person in a long coat, from behind or from the side. It breathes, shifts its weight and looks around. With no turn it looks to +y, away from the camera. |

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
| `world` | `vec3 env(vec3 p, vec3 d, float rough)`, what a mirror of this roughness at `p` sees of the world in the direction `d`, and what a ray of the camera sees with 0. `vec3 toSun(vec3 p)`, `vec3 sun(vec3 p)`, `vec3 fill(vec3 p, vec3 n)`: the way to its sun, the light of it there, and the light from all around on a side. | `float meet(Ray r)`, where a ray meets its ground, or -1, with one of two: `Surface skin(vec3 p, float t, inout vec3 n)` for a floor or a wall, which is lit as a thing, or `vec3 ground(Ray r, float t, float open, out vec3 mirror, out float shine)` for water. It gives its own light, without its mirror, and says where its mirror looks and how strong it is: the picture adds what is there. `vec4 air(Ray r, float t)`, the light of the air up to `t` in `rgb`, and what is left of the light behind it in `a`. `vec3 area(vec3 p, vec3 n, out vec3 to, out float far, out float soft)`, the light of a window before its shadow, and where that comes from. `vec3 lamps(vec3 p, vec3 n)`, light with no shadow. |
| `thing` | `float map(vec3 p)`, the distance to it, or `vec2 map(vec3 p)` with a number of its material from 0 to 15 in y, or `bool meet(Ray r, inout Hit h)` with a formula. `Surface skin(vec3 p, float id, inout vec3 n)`. A `bound`. | `float shadowMap(vec3 p)`: a simpler form for shadows and for the dark where it stands. `vec3 glowOn(vec3 p, vec3 n)`: light that it throws. |
| `skin` | `Surface skin(vec3 p, float id, inout vec3 n)`, for the option `skin` of a thing. | |
| `air` | `vec4 through(Ray r, float t)`: the light of the air in `rgb`, and what is left of the light behind it in `a`. | |
| `tool` | Functions for parts that have it in `needs`. | |

- A place `p` is in the space of the thing. `int nth` is the number of its place, `float away` how far the eye is, for `footprint(away)` and `fine(away, size)`, and `vec3 toEye` the way to the eye. `vec3 here` is the place in the world.
- `each` is a value for each place: a number, two to four numbers, or a color. It is a variable of that name in the GLSL.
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

- `vec3 see(Ray r)` is the picture of all parts. `Hit meetAll(Ray r, float far)` is the first thing on a ray, with no world. `vec3 lit(Hit h, Ray r)` is its light, with no air. `vec4 through(Ray r, float t)` is the air of the parts.
- `bool castBell_is(Hit h)` says if a hit is of that part, and `int placeOf(Hit h)` which place it is.
- Each function of a part is there with the name of the part in front: `castBell_profile(0.5)`. A second part with the same name is `castBell2`, or the next number that is free, so give it a `name`.

## What it costs

On an Apple M5 Max, a frame of the examples of these parts takes 0.35 to 0.9 seconds at 1920 by 1080: the persons take the most. A tray of 200 blocks with raised words takes 0.9 seconds. Each thing is marched in its own bound only, so a thing does not slow down the others. What costs most is a `map` with much detail in shadows: give the thing a `shadowMap`.

- Put many things of one kind into one part with many places. Three parts of `coatFigure` are three programs in one, which takes the GPU some seconds more to compile.
- A GPU has 16 textures for one picture, and room for some values. The message for too many says how many each part has.
- Metal, and a floor with much gloss, look for other things in their mirror, so they cost about two times as much.

## Use them as a start

A part is a start, and the light of the film is yours. Give it colors, a place in the picture, and a lens. Two films with the same studio and the same camera look like one film.
