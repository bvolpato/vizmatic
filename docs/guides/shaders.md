---
title: Pictures from GLSL
nav: Pictures from GLSL
section: Motion
order: 5
description: A picture whose pixels come from a few lines of GLSL. The library gives the camera, focus, motion blur, a film tone, carved letters, noise, lamps, window light, fog and water, and a GPU draws it.
---

## A first picture

`shader({ glsl })` is a node whose pixels come from GLSL of the film. Use it for what no mark and no mesh can be: a stone with a word in it, fog with light in it, a sea of lights, a night sky, a macro shot. It lies in the film as a picture does. It fades, moves, blends and has a matte, and the marks of the stage are over and under it.

For a place with things in it, such as a studio with words on blocks, there are [parts](parts.html): `shader({ parts: [studio(), block({ words })] })` needs no GLSL. For wood, metal, stone and paper in GLSL of your own, there are [skins](parts.html#skins): `shader({ skins: { oak: woodSkin() } })` is `Surface oak(inout Hit hit, Ray ray)`.

```film paired label="A word in a stone, in the light of a low sun"
import { film, letters, shader } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [-1.6 + t * 0.3, -6, 1.5], target: [0, 0, 1.05], lens: 2200, aperture: 0.02 }),
        uniforms: { sun: [-0.9, -0.35, 0.28], warm: '#ffc890' },
        textures: { word: letters('ATTENTION', { font: 'serif', size: 0.3 }) },
        glsl: `
        float map(vec3 p) {
            float stone = sdRoundBox(p - vec3(0.0, 0.2, 1.0), vec3(1.6, 0.25, 0.95), 0.05) + 0.02 * fbm(p * 5.0, 3);
            stone = carve(stone, word(p.xz - vec2(0.0, 1.05)), p.y + 0.05, 0.08);
            return min(stone, p.z - 0.08 * fbm(p.xy * 1.5, 3));
        }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(sun), air = sky(ray.direction, toSun);
            Hit hit = march(ray, 60.0);
            if (!hit.found) return air;
            hit.n = bumped(hit.n, hit.p, 40.0, 0.04);
            Surface s = surface(vec3(0.34) + 0.16 * fbm(hit.p * 7.0), 0.8);
            vec3 c = shade(s, hit, ray, toSun, warm * 2.4) * shadow(hit.p, toSun)
                + around(s, hit, ray, vec3(0.08, 0.12, 0.22), vec3(0.16, 0.14, 0.14), vec3(0.05)) * occlusion(hit.p, hit.n);
            return mix(c, air, fog(ray, hit.t, 0.05, 0.5));
        }`,
    }))
    s.wait(3)
})
```

The GLSL is GLSL ES 3.00 without its first lines: no `#version`, no `precision`, no `main`. A number with a point is a float, so write `2.0` and not `2`. A line of GLSL that does not compile stops the film with that line, what is wrong, and often what to write. `vizmatic check` finds it too. On a machine with no browser, the check warns that it did not look at the GLSL.

## Light in space, or paint on the stage

The GLSL starts with one of two functions.

- `vec3 light(Ray ray)` is a scene in space. It gives the light that comes along a ray: `ray.origin` and `ray.direction`. It needs a `camera`. Units are yours, and z is up, as in `solid3d`. Set `up: 'y'` for a scene where y is up.
- `vec3 paint(vec2 at)` is a drawing. `at` is a place of the picture in stage pixels, from its middle, with y down.

Both can return `vec4`, with an alpha. A shader in the form of Shadertoy, with `mainImage`, works too.

Numbers are light: twice the number is twice the light, and there is no limit at 1. A color of a film, such as `'#ffc890'`, arrives as light when it is a uniform. In the GLSL, `fromScreen(vec3(1.0, 0.8, 0.6))` is the light of a color.

## The camera

| Camera | What it does |
|---|---|
| `eye`, `target` | Where the camera is, and where it looks. |
| `lens` | How long the lens is, in stage pixels. 1680 is a normal view, and 4000 is a long lens. |
| `focus` | What is sharp: a distance, or a point of the scene. Defaults to the target. |
| `aperture` | How wide the lens is open, as a radius in units of the scene. 0 is all sharp. |
| `roll`, `center` | A turn around the line of sight, and where on the picture the target is. |

The camera, and each of its values, can be a function of the time. `node.spot([x, y, z])` is `[x, y, scale]`: the place of a point of the scene on the stage, for a label or a mark of the film. It is null behind the camera.

### A camera through poses

`cameraPath` is a camera that goes through poses at times. It starts and ends at rest, and it goes through the poses between on one smooth line. Each value goes from pose to pose with no overshoot: it does not stop where it goes on in the same direction, and it stops where it turns around or comes to a rest. So a way with a corner is slow at the corner. For a round way, give more poses.

```film paired label="The camera goes to a brass ball, past it, and shakes when a blow comes"
import { cameraPath, film, hit, shader, type CameraPose } from 'vizmatic/stage'

const wide: CameraPose = { eye: [-2, -9, 3.2], target: [0, 0, 1], lens: 1500, aperture: 0.03 }
const near: CameraPose = { eye: [-0.8, -3.4, 1.3], target: [0, 0, 1], lens: 1800 }
const past: CameraPose = { eye: [1.9, -2.2, 1.6], target: [0.6, 5, 0.8], roll: 0.04 }

export default film({ fps: 30, bloom: 0, shader: { shutter: 1 / 60, grain: 0.05, vignette: 0.3 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, wide], [2, near], [3.6, past]], { shake: (t) => hit(t, 2.2, { size: 0.01 }) }),
        glsl: `
        float map(vec3 p) {
            vec3 q = vec3(abs(p.x) - 2.6, mod(p.y, 3.0) - 1.5, p.z);
            return min(min(sdSphere(p - vec3(0.0, 0.0, 1.0), 0.7), p.z), length(q.xy) - 0.3);
        }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.6, -0.5, 0.7)), air = vec3(0.30, 0.23, 0.16);
            Hit hit = march(ray, 60.0);
            if (!hit.found) return air;
            Surface s = surface(vec3(0.40, 0.35, 0.30), 0.7);
            if (length(hit.p - vec3(0.0, 0.0, 1.0)) < 0.72) s = surface(vec3(0.95, 0.6, 0.25), 0.2, 1.0);
            vec3 c = shade(s, hit, ray, toSun, vec3(3.0, 2.6, 2.1)) * shadow(hit.p, toSun) + around(s, hit, ray, vec3(0.1, 0.13, 0.2), air, vec3(0.06)) * occlusion(hit.p, hit.n);
            return mix(c, air, 1.0 - exp(-hit.t * 0.03));
        }`,
    }))
    s.wait(4)
})
```

- A pose has the values of a camera. `lens`, `roll`, `center` and `aperture` default to those of the pose before. `focus` is a point or a distance, and defaults to the target, which then stays sharp while the camera moves.
- A time is seconds of the film, or what the voice says: `[c.cue('the bell'), near]`. Before the first time the camera is at the first pose, and after the last time at the last one. One pose is a camera that stays in its place.
- A hand holds the camera. `hand` is how much it breathes, as a part of the distance to the target, so a wide shot and a macro shot breathe the same on the screen. It defaults to 0.0016, and 0 is a tripod.
- `shake: (t) => size` is a tremble, also as a part of the distance. `hit(t, at, { size: 0.01 })` is a blow.
- `ease` makes the camera stop at each pose, and goes from one to the next on a straight way with that ease: `{ ease: smoother }`.
- The path is a function of the time. For another focus, change what it gives: `camera: (t) => ({ ...path(t), focus: rack(t) })`.
- `solid3d({ camera: path })` takes the same camera, so solids and a shader are in one world.

## Values

`uniforms` are values by their names in the GLSL, with no declaration there. A uniform can be a function of the time, or a value of the timeline.

```ts
import { film, shader } from 'vizmatic/stage'

export default film((s) => {
    const open = s.value(0)
    s.add(shader({
        uniforms: {
            open, // a value of the timeline is a float
            pulse: (t) => 0.5 + 0.5 * Math.sin(t * 4), // a function of the time, read at each sample while the shutter is open
            center: [120, -40], // 2, 3 or 4 numbers are a vec2, a vec3 or a vec4
            ink: '#5cc4f0', // a color is a vec3 of light
            stops: [[0, 0.1], [0.5, 0.8], [1, 0.2]], // a list of vec2, with int stopsCount
        },
        glsl: `
        vec4 paint(vec2 at) {
            float ring = abs(length(at - center) - 300.0 * open) - 6.0 - 4.0 * pulse;
            float glow = 0.0;
            for (int i = 0; i < stopsCount; i++) glow += stops[i].y * exp(-abs(ring) * 0.05);
            return vec4(ink * (1.0 + glow), cover(ring));
        }`,
    }))
    s.play(open.to(1, { duration: 2 }))
})
```

9 numbers are a `mat3`, 16 are a `mat4`, and any other count is a list of floats. A `Float32Array` is a list of floats at each length, such as `new Float32Array([0.2, 0.5, 0.9])` for three bars. A list that is a function can change its length: the count says how many are in use. A function keeps the kind of value that it gives at the start of the film. A value that is not a finite number stops the film, and the message has the name and the time.

## Letters, drawings and lists

`textures` are larger things by their names. Each name is a function in the GLSL, and the sampler for `texture` and `texelFetch`.

```ts
import { circle, film, group, letters, numbers, picture, rect, shader, text } from 'vizmatic/stage'

export default film((s) => {
    const page = group(rect(400, 300, { fill: '#f4efe2', stroke: null }), text('PAGE', { size: 90, color: '#222222' }))
    const heights = Float32Array.from({ length: 64 * 64 }, (_, i) => Math.sin(i % 64 / 5) * Math.cos(Math.floor(i / 64) / 7))
    s.add(shader({
        camera: { eye: [0, -8, 3], target: [0, 0, 0.5] },
        textures: {
            word: letters('attention', { font: 'serif', size: 0.6 }), // float word(vec2 at): less than 0 inside of the letters
            ring: letters(circle(50, { stroke: 'ink', width: 12 }), { size: 2 }), // the shape of a node, 2 units high
            page: picture(page, { width: 2 }), // vec4 page(vec2 at): a drawing, 2 units wide
            lamps: [[0, 0, 1], [1, 0, 2]], // vec3 lamps(int i), with int lampsCount
            hills: numbers(heights, { size: [64, 64], repeat: true }), // float hills(vec2 uv), smooth
        },
        glsl: `
        vec3 light(Ray ray) {
            Hit hit = ground(ray, 0.0);
            if (!hit.found) return vec3(0.02);
            vec4 sheet = page(hit.p.xy + vec2(2.0, 0.0));
            vec3 c = vec3(0.1 + 0.05 * hills(hit.p.xy * 0.1)) * (1.0 - sheet.a) + sheet.rgb;
            c += smoothstep(0.01, -0.01, min(word(hit.p.xy), ring(hit.p.xy - vec2(3.0, 0.0))));
            for (int i = 0; i < lampsCount; i++) c += heat(2700.0) * lampAir(ray, hit.t, lamps(i), 0.05) * 0.1;
            return c;
        }`,
    }))
    s.wait(1)
})
```

- `letters` gives the distance to the edge of letters of any font, so an edge is sharp from near and from far. `size` is how high a capital is, in units of the GLSL, and 0, 0 is the middle of the text. `fat` makes thin strokes wider. A node or a path has a distance too, and then `size` is how high all of it is. The distance is smooth, so cut letters have walls and bevels: `carve` and `raise` do that.
- In `light`, y of a letter or of a drawing goes up. In `paint`, it goes down, as on the stage.
- The color of a drawing is light, with its alpha multiplied in: `under * (1.0 - page.a) + page.rgb`.
- A texture can be a function of the time. It is read one time for each frame.

### Many words, and numbers from a file

A GPU has at least 16 textures for one picture, and most have no more. Many words are one texture, on one sheet. Data of a script is a short text in a JSON file.

```ts
import { film, letters, numbers, shader } from 'vizmatic/stage'

// A script writes this to a JSON file, and the film imports it.
const wave = (k: number) => Math.sin(k / 64 * Math.PI * 2)
const file = numbers.pack(Float32Array.from({ length: 64 * 64 }, (_, i) => wave(i % 64 * 3) * wave(Math.floor(i / 64) * 2 + i % 64)), { type: 'i16' })

export default film((s) => {
    s.add(shader({
        textures: {
            name: letters(['ANNA', 'MARIA', 'JOHN'], { font: 'serif', size: 90 }), // float name(int i, vec2 at), vec2 nameSize(int i), int nameCount
            relief: numbers.packed(file.data, { ...file, size: [64, 64], repeat: true }), // float relief(vec2 uv)
        },
        glsl: `
        vec4 paint(vec2 at) {
            int i = clamp(int(floor(at.y / 250.0 + 1.5)), 0, nameCount - 1);
            vec2 q = at - vec2(0.0, 250.0 * float(i) - 250.0);
            float plate = sdRoundBox(q, vec2(nameSize(i).x * 0.5 + 60.0, 90.0), 16.0);
            vec3 brass = fromScreen(vec3(0.72, 0.55, 0.28)) * (1.0 + 0.2 * relief(at / 300.0));
            return vec4(mix(brass, vec3(0.02), cover(name(i, q))), cover(plate));
        }`,
    }))
    s.wait(1)
})
```

- `letters([...])` takes up to 256 words. Each has its middle at x = 0, and all stand on one line: at y = 0 is the middle of a capital. `nameSize(i)` is how wide and how high the ink of word `i` is, to make a plate for it or to make it fit. The letters are as large as the sheet allows, up to 128 texels for a capital. For a word that fills the picture, give `letters('word')`. A word that is too long for the sheet stops the film, and the message says what to give.
- `numbers.pack(values, { type })` gives `{ data, type, scale }`, and `channels` for a list of vectors. The types are `u8`, `i8`, `u16`, `i16` and `f32`. Without a `scale`, it is as fine as the largest number allows. `data` is the base64 of the bytes of a list of numbers, so NumPy writes it too: `base64.b64encode(np.round(values / scale).astype("<i2").tobytes())`. `numbers.packed(...).array` is the list for the film.
- A picture that reads more textures than the GPU has stops with a message that names each one.

## Many small lights

`points` are lights in the scene: a swarm, a city, lanterns on a sea. A hundred thousand of them cost a few milliseconds. A light that is smaller than a pixel keeps its light, so a far plain does not flicker, and a light that is out of focus is a disc of the lens.

```ts
import { film, hash, shader } from 'vizmatic/stage'

export default film((s) => {
    const home = Array.from({ length: 2000 }, (_, i) => [hash(i) * 20 - 10, hash(i, 1) * 20, 0.2 + hash(i, 2)] as const)
    s.add(shader({
        camera: { eye: [0, -4, 1.4], target: [0, 8, 0.5], aperture: 0.04, focus: 6 },
        points: {
            flies: {
                at: (t) => home.map(([x, y, z], i) => [x + 0.2 * Math.sin(t + i), y, z + 0.1 * Math.sin(t * 1.7 + i * 2)] as const),
                color: '#d8ff9a', strength: 6, size: 0.012, reach: 1.2,
            },
        },
        glsl: `
        float map(vec3 p) { return p.z - 0.2 * fbm(p.xy * 0.6); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 60.0);
            Surface s = surface(vec3(0.05, 0.08, 0.03), 0.9);
            seen(hit, s);
            return hit.found ? s.color * 0.02 : vec3(0.001, 0.002, 0.004);
        }`,
    }))
    s.wait(1)
})
```

- `seen(hit, surface)` in the GLSL says what hides the lights, and what they light when they have a `reach`. Without it, no light is hidden.
- `color` is one color, a color for each, or a `Float32Array` of light, with three numbers for each light. `size` is the radius.
- `fade` is how much of their light the air takes on each unit of the way to the eye.
- With `tail`, a place for each, a point is a streak from `at` to there: a spark, or a piece of a thread. Two streaks that meet are one line with no bead. `taper: 1` makes a streak thin and dark at its tail, with a hot head.
- `cover` is how much a point hides of what is behind it. With 0 it is light, and with 1 it is paint, such as snow before a bright wall. With `pixels: true`, sizes are pixels of the stage where the camera is sharp. [Parts](parts.html#air) has sparks, streams and swarms that are ready.
- `vec3 flies(vec2 at)` in the GLSL is a picture of the lights at a place of the picture, for a reflection in water or in a wet floor. `flies(at, soft)` is that picture, softer by this many stage pixels. `spot(p)` is the place of a point. With `shown: false`, only the GLSL shows the lights.

## Noise that is read

`tile` is noise from a block that is made one time, so it costs little. Use it for skins, for the shape of a rough thing, and for air that a ray goes through. Four numbers come from one read.

```ts
import { film, shader, tileAt } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    const ground = (x: number, y: number) => 0.5 * tileAt([x * 0.4, y * 0.4, 0])[0] // the ground of the GLSL, for a thing that stands on it
    s.add(shader({
        camera: (t) => ({ eye: [-2 + t * 0.2, -6, 1.9], target: [0, 0, 0.5], lens: 2000, aperture: 0.015, focus: [0.3, 0.2, 0.6] }),
        uniforms: { ball: [0.3, 0.2, ground(0.3, 0.2) + 0.42], toSun: [-0.57, -0.57, 0.59] },
        glsl: `
        float map(vec3 p) { return min(p.z - 0.5 * tile(vec3(p.xy * 0.4, 0.0)).x, sdSphere(p - ball, 0.45) - 0.05 * tile(p * 2.0).x); }
        vec3 light(Ray ray) {
            vec3 air = sky(ray.direction, toSun);
            Hit hit = march(ray, 60.0);
            if (!hit.found) return air;
            float wide = footprint(hit.t);
            vec4 big = tile(hit.p * 0.8, wide * 0.8), small = tile(hit.p * 12.0, wide * 12.0);
            hit.n = normalize(hit.n + 0.25 * vec3(small.y, small.w, big.y) * fine(hit.t, 0.05));
            vec3 color = vec3(0.27, 0.20, 0.14) * (1.0 + 1.6 * tileFbm(hit.p * 2.5, 9, wide * 2.5)) * (1.0 - 0.6 * smoothstep(0.30, 0.42, small.z));
            Surface s = surface(color, 0.85);
            vec3 c = shade(s, hit, ray, toSun, vec3(2.6, 2.3, 1.9)) * shadow(hit.p, toSun)
                + around(s, hit, ray, vec3(0.30, 0.42, 0.62), vec3(0.30, 0.30, 0.28), vec3(0.10)) * occlusion(hit.p, hit.n);
            return mix(c, air, fog(ray, hit.t, 0.012, 0.3));
        }`,
    }))
    s.wait(3)
})
```

- `vec4 tile(vec3 p)` gives four kinds of noise: `x` is as `fbm(p, 4)`, `y` is noise with 2 waves in a unit, `z` is how far it is to the edge of one of 2 cells in a unit, and `w` is noise with 4 waves in a unit. `x`, `y` and `w` have about 0 as their mean.
- Give `tile(p, wide)` how wide a pixel is there, in units of `p`: `footprint(hit.t)` times the factor of the place. What is finer than a pixel is then smooth, so a far ground does not boil. Without it, the noise is as fine near and far.
- `tileFbm(p, octaves)` and `tileFbm(p, octaves, wide)` are `fbm` from the block. Up to 5 octaves are one read, and each 4 more are one more read.
- The block is 128 numbers for 6 units of `p`, and they are mixed in straight lines. Where one of them is wider than about 6 pixels, a shape from `tile` in a `map` has flat facets. Give it a wider normal there: with `tile(p * 2.0)` in the map, `hit.n = normal(hit.p, 0.04 / 2.0)` after `march`. Very near the eye, use `fbm`, or a second read with a larger factor. A color and a bump in a skin have no facets.
- The block has 6 waves of `x` on a side, and then it repeats, askew. On a wide ground, mix two sizes, such as `tile(p).x + 0.6 * tile(p * 0.17).x`, so that nobody sees it.
- `float fine(float t, float size)` is how much of a detail of this size a pixel still shows at the distance `t`: 1 near the eye, and 0 where it is finer than a pixel or out of focus. Multiply bumps, scratches and grain with it.
- `tileAt([x, y, z])` is `tile(p)` in the film.

On an Apple M5 Max, at 1920 by 1080 with 16 samples, a read in the skin of a thing near the eye costs 0.5 ms where `fbm(p, 5)` costs 3. Noise that is as fine as a pixel costs 3 ms too. In the map of a rock it costs 10 ms where `fbm(p, 5)` costs 84, and in fog of 44 steps 5 ms where it costs 150. The block takes 10 MB of the GPU. A second read in a map, as `tileFbm(p, 9)` has it, can cost more than `fbm`: use it for skins.

## The light of a window

Metal looks like metal when it mirrors something: a window, a white wall, a fire. `window` is a rectangle of light. A surface sees it as a mirror of its roughness does, and it lights what is in front of it.

```ts
import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.4 - t * 0.1, -5, 1.9], target: [0, 0, 0.62], lens: 2300, aperture: 0.02 }),
        samples: { film: 16, most: 48 }, mostLight: 8,
        glsl: `
        Window day() { return window(vec3(-3.0, 0.2, 2.2), vec3(0.5, 1.5, 0.0), vec3(0.0, 0.0, 1.7), vec3(6.4, 6.8, 7.6), vec2(3.0, 4.0), 0.12); }
        Window wall() { return window(vec3(1.5, -6.0, 2.4), vec3(4.5, 1.0, 0.0), vec3(0.0, 0.0, 2.2), vec3(0.42, 0.40, 0.37)); }
        Window fire() { return window(vec3(4.5, 2.5, 0.9), vec3(0.4, -0.8, 0.0), vec3(0.0, 0.0, 0.6), vec3(5.0, 1.8, 0.5)); }
        vec2 map(vec3 p) { return nearer(vec2(p.z, 1.0), vec2(smin(sdCylinder(p - vec3(0.0, 0.0, 0.25), 0.62, 0.22) - 0.03, sdSphere(p - vec3(0.0, 0.0, 0.85), 0.36), 0.2), 2.0)); }
        vec3 room(vec3 p, vec3 d, float rough, vec3 way) { return vec3(0.03) + windowSeen(day(), p, d, rough, way) + windowSeen(wall(), p, d, rough, way) + windowSeen(fire(), p, d, rough, way); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 14.0);
            if (!hit.found) return vec3(0.018, 0.016, 0.015);
            float wide = footprint(hit.t), seen = windowShadow(day(), hit.p + hit.n * 0.004), open = occlusion(hit.p, hit.n);
            if (hit.id < 1.5) {
                float grain = tile(vec3(hit.p.x * 0.6, hit.p.y * 9.0, 0.3), wide * 9.0).x;
                Surface wood = surface(vec3(0.24, 0.125, 0.055) * (1.0 + 1.4 * grain), 0.45 + 0.3 * grain);
                return windowShade(wood, hit, ray, day()) * seen + (windowShade(wood, hit, ray, wall()) + windowShade(wood, hit, ray, fire()) + wood.color * 0.04) * open;
            }
            // Brass that a lathe turned: its mirror is wider along the profile. At the axis it has no lines.
            float out_ = length(hit.p.xy), worn = 0.5 + 1.4 * tile(hit.p * 2.0, wide * 2.0).x;
            vec3 across = cross(normalize(vec3(-hit.p.y, hit.p.x, 1e-4)), hit.n) * smoothstep(0.0, 0.2, out_), d = reflect(ray.direction, hit.n);
            vec3 brass = mix(vec3(0.40, 0.23, 0.09), vec3(0.90, 0.64, 0.30), clamp(worn, 0.0, 1.0));
            // What is under the horizon is the wood.
            vec3 c = brass * room(hit.p, d, 0.20 - 0.1 * worn, across * 0.3) * mix(0.3, 1.0, open) * smoothstep(-0.12, 0.05, d.z) + brass * vec3(0.16, 0.085, 0.04) * smoothstep(0.05, -0.12, d.z);
            return c + brass * windowLight(day(), hit.p, hit.n) * seen * 0.15;
        }`,
    }))
    s.wait(3)
})
```

- `Window window(at, x, y, color)` is a rectangle with its middle at `at`. `x` and `y` are its two half sides, so their length is half of its width and of its height. `color` is its light, and 4 to 8 is a window of a dark room. `window(at, x, y, color, panes, bar)` has panes, such as `vec2(3.0, 4.0)`, with bars of the width `bar` between them, and the sky is brighter at its top. A `Window` has `at`, `x`, `y`, `color`, `panes` and `bar`. It is seen from both sides.
- `vec3 windowSeen(w, p, d, rough)` is what a mirror at `p` sees of it in the direction `d`. A smooth mirror sees the panes, and a rough one a soft light. For metal with lines, as a brush or a lathe leaves them, give `windowSeen(w, p, d, rough, way)`: `way` goes across the lines, and its length is how rough the metal is in that way. With the ray of the camera, it is the window itself, behind all.
- `vec3 windowLight(w, p, n)` is its light on a place that looks to `n`. Multiply it with the color. In front of a large window it is the color of the window.
- `vec3 windowShade(s, hit, ray, w)` is both for a `Surface`, as `shade` is for a lamp.
- `float windowShadow(w, p)` is how much of the window a place sees. Each sample looks at another place of the window, so the shadow is as soft as that of a large light.
- `mostLight: 8` is the most light that one sample gives, as a factor of white. A tiny mirror of a lamp is then no white speck that boils in the next frames. It is off by default, because it also takes the white core of a flame and of hot metal, and their glare.

## Things with a formula

A ray meets a ball or a pole with a formula, and it needs no steps. A picture of poles, pipes, boxes and balls is then fast, and a thin pole far away is clean.

```ts
import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [-3 + t * 0.3, -9, 2.2], target: [0, 4, 0.8], lens: 1700 }),
        uniforms: { toSun: [-0.83, 0.47, 0.3] },
        glsl: `
        float shadowMap(vec3 p) {
            vec3 q = vec3(repeat(p.xy - vec2(0.0, 1.0), vec2(2.0)), p.z);
            return sdBox(p - vec3(0.0, 9.0, 0.6), vec3(7.2, 10.2, 0.8)) > 0.5 ? 0.5 : min(sdCapsule(q, vec3(0.0), vec3(0.0, 0.0, 1.0), 0.06), sdSphere(q - vec3(0.0, 0.0, 1.1), 0.12));
        }
        vec3 light(Ray ray) {
            Hit hit = ground(ray, 0.0);
            hit.id = 1.0;
            float t0, t1;
            // The box around all of them: what is outside of it needs no look at each one.
            if (inBox(ray, vec3(-7.2, -1.2, 0.0), vec3(7.2, 19.2, 1.3), t0, t1) && t0 < hit.t) for (int i = 0; i < 77; i++) {
                vec3 foot = vec3(float(i % 7) * 2.0 - 6.0, float(i / 7) * 2.0 - 1.0, 0.0), top = foot + vec3(0.0, 0.0, 1.0);
                Hit pole = hitRound(ray, foot, top, 0.08, 0.04), ball = hitBall(ray, foot + vec3(0.0, 0.0, 1.1), 0.12);
                if (i % 3 == 0) pole = hitTube(ray, foot, top, 0.06);
                if (i % 3 == 1) pole = hitCapsule(ray, foot, top, 0.06);
                pole.id = 2.0;
                ball.id = 3.0;
                hit = nearer(hit, nearer(pole, ball));
            }
            Hit curb = hitBox(ray, vec3(-60.0, -2.4, 0.0), vec3(60.0, -1.7, 0.2));
            curb.id = 1.0;
            hit = nearer(hit, curb);
            vec3 air = sky(ray.direction, toSun);
            if (!hit.found || hit.t > 200.0) return air;
            Surface s = surface(hit.id < 1.5 ? vec3(0.12, 0.11, 0.10) : hit.id < 2.5 ? vec3(0.03, 0.035, 0.04) : vec3(0.55, 0.36, 0.14), hit.id < 1.5 ? 0.7 : 0.35);
            vec3 sideways = normalize(toSun + 0.02 * (vec3(random(3), random(4), random(3, 1)) - 0.5));
            vec3 c = shade(s, hit, ray, toSun, vec3(3.0, 2.1, 1.2)) * shadow(hit.p + hit.n * 0.01, sideways, 8.0, 0.02)
                + around(s, hit, ray, vec3(0.20, 0.30, 0.48), vec3(0.45, 0.36, 0.28), vec3(0.06)) * occlusion(hit.p, hit.n, 0.3);
            return mix(c, air, fog(ray, hit.t, 0.012, 0.2));
        }`,
    }))
    s.wait(3)
})
```

- `hitBall(ray, at, r)`, `hitBox(ray, low, high)`, `hitCapsule(ray, a, b, r)`, `hitTube(ray, a, b, r)` and `hitRound(ray, a, b, r1, r2)` give a `Hit`: a ball, a box between two corners, a limb with round ends, a bar with flat ends, and a limb that gets thinner from `a` to `b`. From inside, a ball and a box are hit on their other side, as a room is.
- `bool inBox(ray, low, high, t0, t1)` says if a ray goes through a box, and writes where it goes in and out. Use it around things that cost much.
- `Hit nearer(a, b)` is the one of two hits that is nearer. `vec2 nearer(a, b)` is that for a `vec2 map`. GLSL has no `a ? b : c` for a `Hit`.
- `float shadowMap(vec3 p)` of yours is a map for `shadow`, `shadowTo` and `windowShadow`, which then need no `map`. Give what casts a shadow in a simple form, with no carved letters, and leave out a floor that casts none. `occlusion` takes `map`, where you have one, because it needs what is under a place too.
- `random(k, stream)` has other numbers than `random(k)` for the same `k`, so a part of a picture can have a stream of its own.

## Samples, focus and motion blur

Each pixel is the mean of several samples. They differ in their place in the pixel, on the lens and in time, so edges, focus and motion blur come from the same samples.

- `samples` defaults to 16, and to 4 in a draft. A large preview that plays has 1, and a preview at rest has 4. A part of the picture with little noise gets fewer, 4 at least: most pictures of 16 samples draw 5 to 12 on average, and look the same. Give 48 or more for a picture that is far out of focus, or that uses `random` and `glossy`. `{ film: 16, most: 64 }` gives the parts with much noise up to 64, which in many pictures takes the time of 16 for each and has two thirds of the noise. `{ film: 64, draft: 8, least: 64 }` gives all parts 64.
- `shutter` is how long the shutter is open, in seconds. It is open around the time of the frame, so a label at `node.spot` stays on a thing that moves. It defaults to 1 / 96, and 0 is off. An export with motion blur of its own, as `high` and `master` have, gives each of its pictures a part of the samples, so it does not cost more.
- `random(k)` in the GLSL is a random number of the pixel and of the sample, for a soft shadow or a rough mirror. Its noise is fine, and more samples make it smaller. White specks can be samples that are far over white: give `mostLight: 8` to limit each of them.

### What each shader of a film has

A film gives the values of its lens and of its film stock one time: `film({ shader: { shutter: 1 / 60, grain: 0.06, vignette: 0.3, glare: 0.06, samples: 16 } })`, and the same in `narrated`. A shader that names one of them keeps its own. `glare`, `vignette` and `grain` are for scenes in space: a drawing with `paint` can be a small part of the frame, and it has only the `shutter` and the `samples` of the film.

## Tone

| Option | What it does |
|---|---|
| `tone` | `'film'` has the contrast of a film, keeps the hue of a bright light, and lets it go to white in the end. It is the default for `light`. `'neutral'` keeps the colors of what is not brighter than the screen. `'plain'` shows each color as it is, and is the default for `paint`. |
| `exposure` | How much light there is. It can be a function of the time. |
| `mostLight` | The most light that one sample gives, as a factor of white. Off by default: a flame and hot metal need more than a limit that removes specks. |
| `glare` | How much light the lens spreads around bright things. Defaults to 0.04 for `light`, and 0 is off. |
| `vignette`, `grain` | Dark corners, and film grain, from 0 to 1. Both are off. |

The bloom of the film comes after that, as for each picture. A picture with lights of its own often looks best in a film with `bloom: 0`.

## The library of GLSL

Each function is there when the GLSL names it. A function of your own with the same name takes its place.

`march`, `normal`, `shadow`, `shadowTo`, `occlusion` and `thin` need `float map(vec3 p)`: the distance from a place to the nearest thing. A map can return `vec2`, and then its y is in `hit.id`, so that one map has several materials. `marchLand` and `landShadow` need `float land(vec2 p)`, the height of a land. `throughAir` needs `float air(vec3 p)`, how thick the air is, and `vec3 airLight(vec3 p)`, the light at a place. `shadow`, `shadowTo` and `windowShadow` take `float shadowMap(vec3 p)`, where you have one, and `occlusion` takes it where there is no `map`.

| The picture and the camera | |
|---|---|
| `float time`, `vec2 size`, `vec2 pixel`, `vec3 eye`, `vec3 UP` | The time of the film in seconds, the size of the picture, the pixel of the output from the top left, where the camera is, and the direction that goes up. |
| `float focus`, `float aperture` | How far from the camera it is sharp, and how far its lens is open, as the camera has them at this moment. |
| `struct Ray { vec3 origin; vec3 direction; }` | A ray. `Ray(p, d)` makes one. |
| `struct Hit { bool found; float t; vec3 p; vec3 n; float id; }` | What a ray meets: the distance on the ray, the place, and the direction that the surface looks to. |
| `struct Surface { vec3 color; float rough; float metal; vec3 glow; }` | A surface. `surface(color, rough)` and `surface(color, rough, metal)` make one. |
| `float height(vec3 p)`, `vec2 plan(vec3 p)`, `vec3 place(vec2 plan, float height)` | How high a place is, where it is on the ground, and back. |
| `struct Window { vec3 at; vec3 x; vec3 y; vec3 color; vec2 panes; float bar; }` | A rectangle of light. `window(at, x, y, color)` makes one. |
| `float footprint(float t)` | How wide a pixel is at a distance. |
| `float fine(float t, float size)` | How much of a detail of this size a pixel still shows at a distance: 1 near the eye, and 0 where it is finer than a pixel or out of focus. |
| `float random(int k)`, `random(k, stream)` | A random number of this pixel and this sample. Give another `k` for each use. |
| `vec2 spot(vec3 p)`, `Ray ray(vec2 at)` | Where a place is on the picture, and the ray through a place of the picture. |
| `void seen(Hit hit, Surface s)`, `seen(hit, s, left)` | For `points`. `left` is how much light is left behind fog. |
| `vec3 fromScreen(vec3 color)`, `vec3 toScreen(vec3 light)`, `float luma(vec3 light)` | The light of a color, the color of light, and how bright it is. |
| `vec3 heat(float kelvin)` | The color of a thing that glows: 1900 is a candle, 2700 a bulb, 6500 daylight. |

| Noise | |
|---|---|
| `float hash(p)`, `vec2 hash2(p)`, `vec3 hash3(p)` | Random numbers of a place, from 0 to 1. `p` is a `vec2`, a `vec3`, or a float. |
| `float noise(p)`, `float valueNoise(p)` | Smooth waves from about -1 to 1, and smooth random numbers from 0 to 1. |
| `float fbm(p)`, `fbm(p, octaves)` | Noise of many sizes, from about -0.6 to 0.6. |
| `vec4 tile(vec3 p)`, `tile(p, wide)` | Four kinds of noise from one read: fbm, noise, cells, finer noise. `wide` is how wide a pixel is in units of `p`. |
| `float tileFbm(vec3 p, int octaves)`, `tileFbm(p, octaves, wide)` | `fbm` from `tile`, with one read for up to 5 octaves. |
| `float ridges(p, octaves)` | Noise with sharp crests, as of mountains, from 0 to about 1. |
| `vec3 voronoi(p)` | Cells: the distance to the nearest point, the distance to the edge, and a random number of the cell. |

| Distances | |
|---|---|
| `sdSphere(p, r)`, `sdBox(p, halfSize)`, `sdRoundBox(p, halfSize, r)`, `sdEllipsoid(p, r)` | A ball, a block, a block with round edges, an egg. The blocks also work in 2D. |
| `sdCylinder(p, r, halfHeight)`, `sdCone(p, r1, r2, halfHeight)`, `sdTorus(p, R, r)`, `sdCapsule(p, a, b, r)` | A post and a cone that stand, a ring that lies, and a limb from a to b. |
| `sdCircle(p, r)`, `sdSegment(p, a, b)` | Flat shapes. |
| `min(a, b)`, `smin(a, b, k)` | Two shapes as one, and with a round where they meet. |
| `max(a, -b)`, `smax(a, -b, k)` | A shape with another one cut out of it. |
| `extrude(d, z, halfDepth)`, `revolve(p, offset)` | A flat shape with a thickness, and the place in a profile that turns. |
| `carve(body, letters, below, depth)`, `raise(body, letters, below, height)` | Letters that a chisel cut, and letters that stand on a face. `below` is how far under the face a place is. |
| `turn(p, angle)`, `repeat(p, cell)` | A turn in a plane, and a pattern. |
| `float cover(float d)` | How much of a pixel a flat shape covers, for `paint`. |

| Rays | |
|---|---|
| `Hit march(ray)`, `march(ray, far)`, `march(ray, far, steps)`, `march(ray, far, steps, true)` | The first place of the map on a ray. A ray that has no more steps near a surface is a hit there. With `true`, it goes on, and is a hit only where it comes to a surface: use it where edges are too wide. |
| `Hit marchLand(ray, far, steps)`, `Hit ground(ray, height)` | The first place of a land, and of a flat ground. |
| `hitBall(ray, at, r)`, `hitBox(ray, low, high)`, `hitCapsule(ray, a, b, r)`, `hitTube(ray, a, b, r)`, `hitRound(ray, a, b, r1, r2)` | Where a ray meets a ball, a box, a limb with round ends, a bar with flat ends, and a limb that gets thinner. Each gives a `Hit`. |
| `bool inBox(ray, low, high, out t0, out t1)` | Does a ray go through a box, and where it goes in and out. |
| `Hit nearer(Hit a, Hit b)`, `vec2 nearer(vec2 a, vec2 b)` | The nearer of two hits, and of two results of a map. |
| `vec3 normal(p, step)` | The direction that the surface of the map looks to. |
| `float shadow(p, toLight)`, `shadow(p, toLight, far, soft)`, `shadow(p, toLight, far, soft, steps)` | How much of a light far away comes to a place. `soft` is its size over its distance: 0.01 is the sun, and 0.1 is a window. A ray has 44 `steps`, and a light near the horizon can need more. |
| `float shadowTo(p, lamp, radius)`, `float landShadow(p, toLight, far, soft)` | The same for a lamp, and for a land. |
| `float occlusion(p, n, reach)`, `float thin(p, n, depth)` | How open a place is to the light around it, and how much light comes through a thing from behind. |
| `vec3 glossy(direction, n, rough, k)`, `vec2 nearRay(ray, p)` | Where a rough mirror sends a ray, and how near a ray comes to a place. |
| `vec3 bumped(n, p, scale, amount)` | The direction `n` with bumps of noise. |

| Light | |
|---|---|
| `vec3 shade(s, hit, ray, toLight, light)` | What a surface gives back of a light from one direction: GGX, rough and metal. With a light of 1, a white surface that looks to it is 1. |
| `vec3 lamp(s, hit, ray, at, color, reach)`, `vec3 spotlamp(s, hit, ray, at, aim, cone, color, reach)` | Lamps. At a third of the reach, a surface has its own color. Multiply with `shadowTo`. |
| `Window window(at, x, y, color)`, `window(at, x, y, color, panes, bar)` | A window, a soft box, the mouth of a furnace: the middle, two half sides and the light. |
| `vec3 windowSeen(w, p, d, rough)`, `windowSeen(w, p, d, rough, way)` | What a mirror of this roughness sees of a window in the direction `d`. `way` is the way in which the mirror is rougher, with its roughness as the length. |
| `vec3 windowLight(w, p, n)`, `vec3 windowShade(s, hit, ray, w)` | The light of a window on a place, and what a surface gives back of it, with its mirror image. |
| `float windowShadow(w, p)` | How much of a window a place sees. |
| `vec3 around(s, hit, ray, top, side, below)` | The light of the sky, of the horizon and of the ground, also in a mirror. Multiply with `occlusion`. |
| `vec3 sky(direction, toSun)`, `vec3 stars(direction, amount)`, `vec3 moon(direction, toMoon, radius)` | Skies from noon to night. |
| `float fresnel(cosine, f0)`, `float reachOf(distance, reach)` | Parts of the above. |

| Air, snow, sparks and water | |
|---|---|
| `float fog(ray, t, density, falloff)` | How much of a ray is lost in fog on the ground. `density` is at the height 0. `mix(color, fogColor, fog(...))`. |
| `float lampAir(ray, t, at, radius)` | The glow of a lamp in air, exact, for any number of lamps. |
| `vec4 throughAir(ray, t, steps)` | Air of your own, with light and shadows in it: `color * a.a + a.rgb`. |
| `float snowfall(ray, t, amount)`, `vec3 sparks(ray, t, at, count, speed, life)` | Snow that falls, and sparks that fly, nearer than `t`. |
| `vec3 waves(p, time, amount, footprint)` | The direction that water looks to. |

## Where it is drawn

A GPU draws the picture at the size of the output, so a zoom of the camera of the film shows more of it, and not larger pixels.

- The preview, `<vz-film>` and Studio draw it in the page, with WebGL 2.
- A movie with `--backend gpu` draws it in the page of the export. With the dither, it is in half floats from the first sample to the last write.
- A movie with the CPU, a still, a contact sheet, a GIF, `vizmatic check` and the SVG export start one headless Chrome, Edge or Chromium for the process, ask it for the pixels of these pictures only, and close it. resvg draws the rest. Set `VIZMATIC_BROWSER_EXECUTABLE_PATH` to use another browser, and `VIZMATIC_BROWSER_ARGS` for arguments of its command line.
- `vizmatic film --jobs 2` draws a movie in parts. All parts use the one GPU, so it helps a film whose marks take the time, and not its GLSL.
- The colors have a fine noise in place of steps. With `--no-dither`, and in a GIF, they have none. With `--quality draft`, a picture has the samples of a draft, in stills too.
- A GPU can drop work, also by the fault of another program. Each draw is asked if it was done, and on macOS the restarts of the GPU are counted. A picture that lost a part is drawn again. After some tries, the film stops with a message. The preview does not count restarts. A slow program is drawn in parts, so that no other program waits long, and a line says when the GPU takes long for a frame.
- A machine with no GPU, such as a CI runner, draws with its processor. The picture is the same to one level, and it can take a minute. Give such a run a small width or few samples.

The same machine gives the same bytes for a frame, in any order. Another GPU can differ in a level here and there, as two GPUs round differently.

`vizmatic film my-film.ts --cost` says how long a frame of each shot takes, which shader takes the time, how many samples were drawn, and what fewer samples and steps bring. See [What the frames cost](exporting.html#what-the-frames-cost). Give each shader a `name`, which is what the report calls it.

```ts
import { film, shader } from 'vizmatic/stage'

export default film((s) => {
    s.add(shader({
        name: 'fog', // the report calls it fog
        samples: 8, // each part of the picture gets 4 to 8 samples, where the default of 16 gives it 4 to 16
        camera: (t) => ({ eye: [t * 0.2, -6, 1.5], target: [0, 0, 1] }),
        glsl: `
        float map(vec3 p) { return min(sdSphere(p - vec3(0.0, 0.0, 1.0), 1.0), p.z); }
        float air(vec3 p) { return 0.1 * exp(-p.z); }
        vec3 airLight(vec3 p) { return vec3(0.9, 0.8, 0.6) * shadow(p, normalize(vec3(-1.0, -0.4, 0.5)), 8.0, 0.02, 12); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 30.0, 80);
            vec4 a = throughAir(ray, hit.found ? hit.t : 15.0, 12);
            return (hit.found ? vec3(0.2) * max(0.0, hit.n.z) : vec3(0.02)) * a.a + a.rgb;
        }`,
    }))
    s.wait(2)
})
```

A picture that stands still is drawn one time. What it costs in motion is what the GLSL does for each pixel. On an Apple M5 Max with other load, a frame at 1920 by 1080 with 16 samples takes 65 ms for a sea with 100,000 lights, 270 ms for a macro shot of a chip with mirrors, and 880 ms for a carved stone with moss, grass, and fog with shadows in it. At 3840 by 2160, they take 250 ms, 890 ms and 3.2 seconds. Of each, 35 ms at 1920 and 120 ms at 3840 are the way of the pixels out of the browser, which a movie does not wait for. Fog with shadows in it takes the most. To make a picture faster, give `shadow` fewer steps, look at `throughAir` first, and return early in `map` when a place is far from a thing: `if (box > 0.5) return box - 0.2;`.
