# Pictures from GLSL

`shader({ ... })` is a node whose pixels come from your GLSL. The library gives the camera, the samples, the tone and the functions below. Set `bloom: 0` in the film when the picture has lights of its own. Check it with `vizmatic check film.ts`, which compiles the GLSL and shows the line of an error, and look at a still with `vizmatic film film.ts --frame 2`.

```ts
import { film, letters, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    const night = s.add(shader({
        name: 'night',
        camera: (t) => ({ eye: [-1.6 + t * 0.2, -6, 1.5], target: [0, 0, 1], lens: 2200, focus: [0, 0, 1], aperture: 0.02 }), // z is up
        uniforms: { toMoon: [-0.8, -0.3, 0.5], moon: '#c4d4f0', glow: (t) => 1 + Math.sin(t) },
        textures: { word: letters('ATTENTION', { font: 'serif', size: 0.3, fat: 0.005 }) },
        glsl: `
        float map(vec3 p) {
            float stone = sdRoundBox(p - vec3(0.0, 0.2, 1.0), vec3(1.6, 0.25, 0.95), 0.05) + 0.02 * fbm(p * 5.0, 3);
            return min(carve(stone, word(p.xz - vec2(0.0, 1.05)), p.y + 0.05, 0.08), p.z);
        }
        vec3 light(Ray ray) {
            vec3 l = normalize(toMoon);
            Hit hit = march(ray, 60.0);
            vec3 c = vec3(0.002, 0.004, 0.009) + stars(ray.direction, 0.5);
            if (hit.found) {
                Surface s = surface(vec3(0.3) + 0.15 * fbm(hit.p * 7.0), 0.7);
                c = shade(s, hit, ray, l, moon * 3.0) * shadow(hit.p, l)
                    + around(s, hit, ray, vec3(0.01, 0.016, 0.03), vec3(0.012), vec3(0.003)) * occlusion(hit.p, hit.n);
            }
            return mix(c, moon * 0.05, fog(ray, hit.t, 0.04, 0.8));
        }`,
    }))
    const [x, y] = night.spot([0, 0, 2])! // a point of the scene on the stage, for a label
    s.wait(4)
})
```

Metal, skins and far detail:

```ts
import { film, letters, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.4 - t * 0.1, -5, 1.6], target: [0, 0, 0.5], lens: 2300, aperture: 0.02 }),
        samples: { film: 16, most: 48 }, mostLight: 8, // the most light of one sample: no white specks
        textures: { name: letters(['ANNA', 'MARIA'], { font: 'serif', size: 0.16 }) }, // many words in one texture
        glsl: `
        // A window with panes: its middle, two half sides, its light, how many panes, how wide the bars are.
        Window day() { return window(vec3(-3.0, 0.0, 2.2), vec3(0.4, 1.4, 0.0), vec3(0.0, 0.0, 1.5), vec3(6.4, 6.8, 7.6), vec2(3.0, 4.0), 0.10); }
        Window wall() { return window(vec3(0.4, -6.0, 1.4), vec3(4.0, 0.6, 0.0), vec3(0.0, 0.0, 2.2), vec3(0.50, 0.47, 0.42)); }
        float shadowMap(vec3 p) { return sdRoundBox(vec3(abs(p.x) - 0.7, p.yz) - vec3(0.0, 0.0, 0.4), vec3(0.5, 0.2, 0.4), 0.06); } // what casts shadows, with no letters
        vec2 map(vec3 p) { int i = p.x < 0.0 ? 0 : 1; return nearer(vec2(p.z, 1.0), vec2(carve(shadowMap(p), name(i, vec2(p.x + (i == 0 ? 0.7 : -0.7), p.z - 0.42)), p.y + 0.2, 0.03), 2.0)); }
        vec3 light(Ray ray) {
            Hit hit = hitBox(ray, vec3(-6.0, -8.0, 0.0), vec3(6.0, 6.0, 5.0)), thing; // a room from inside, with a formula
            float t0, t1, wide;
            if (inBox(ray, vec3(-1.3, -0.3, -0.01), vec3(1.3, 0.3, 0.9), t0, t1)) { thing = march(ray, 30.0); hit = nearer(hit, thing); }
            wide = footprint(hit.t);
            vec4 skin = tile(hit.p * 3.0, wide * 3.0); // noise that is read: fbm, noise, cells, finer noise
            hit.n = normalize(hit.n + 0.05 * skin.yxw * fine(hit.t, 0.1));
            float brass = step(1.5, hit.id);
            Surface s = surface(mix(vec3(0.22, 0.12, 0.06), vec3(0.88, 0.62, 0.28), brass) * (1.0 + 0.6 * tileFbm(hit.p * 2.0, 5, wide * 2.0)), mix(0.6, 0.22, brass) + 0.2 * skin.x, brass);
            vec3 c = windowShade(s, hit, ray, day()) * windowShadow(day(), hit.p + hit.n * 0.005) + (windowShade(s, hit, ray, wall()) + s.color * 0.03) * occlusion(hit.p, hit.n);
            return c + windowSeen(day(), ray.origin, ray.direction, 0.02) * step(6.0, hit.t);
        }`,
    }))
    s.wait(3)
})
```

Rules:

- GLSL ES 3.00 with no `#version`, no `precision`, no `main` and no `gl_FragColor`. A float has a point: `2.0` and not `2`. `uniforms` and `textures` need no declaration in the GLSL.
- `vec3 light(Ray ray)` is a scene in space and needs a `camera`. `vec4 paint(vec2 at)` is a drawing on the stage, in stage pixels from the middle, with y down. Both can return `vec3` or `vec4`.
- Numbers are light: linear, with no limit at 1. A color uniform is light already. `fromScreen(vec3)` turns a color into light.
- z is up. `up: 'y'` changes that.
- `march`, `normal`, `shadow`, `shadowTo`, `occlusion`, `thin` need `float map(vec3 p)`, or `vec2 map(vec3 p)` with a number of the thing in y, which is `hit.id`. `marchLand`, `landShadow` need `float land(vec2 p)`. `throughAir` needs `float air(vec3 p)` and `vec3 airLight(vec3 p)`.
- `shadow`, `shadowTo` and `windowShadow` go through `float shadowMap(vec3 p)` when you have one, with no letters and no fine detail, and then need no `map`. `occlusion` goes through `map`, and through `shadowMap` where there is no `map`.
- Your own function with a name of the library takes its place. GLSL has no `a ? b : c` for a `Hit`, a `Surface` or a `Window`: use `if`.
- Metal needs something to mirror: give it two or three `window`s (a day window, a white wall at 0.3, a warm one), and `march` for what is near. Multiply bumps with `fine(hit.t, size)`, and give `tile` how wide a pixel is (`footprint(hit.t) * factor`), or far detail boils. A shape from `tile(p * k)` in a map has facets near the eye: `hit.n = normal(hit.p, 0.04 / k)`.
- Uniforms: number, boolean, color, `[x, y]` to `[x, y, z, w]`, 9 or 16 numbers for a matrix, a list of those (with `nameCount`), a function of the time, or `s.value()`. Give a `Float32Array` for a list of floats, because `[a, b, c]` is a vec3.
- Textures: `letters(text, node or path)` is `float name(vec2 at)`, less than 0 inside. `letters(['ANNA', 'MARIA'])` is `float name(int i, vec2 at)` and `vec2 nameSize(int i)`, with `nameCount`: many words in one of the 16 textures of a GPU. `picture(node, { width })` or a node is `vec4 name(vec2 at)` with its alpha multiplied in. A list of points is `vec3 name(int i)` with `nameCount`. `numbers(list, { size: [w, h] })` is `float name(vec2 uv)`. For data of a script: `numbers.pack(values, { type: 'i16' })` is `{ data, type, scale }` for a JSON file, and `numbers.packed(file.data, { ...file, size })` reads it. `tileAt([x, y, z])` is `tile(p)` in the film.
- Points: `points: { flies: { at, color, strength, size, reach, fade, tail, taper, cover, pixels } }` are small lights. `tail` makes streaks and threads, `cover: 1` is paint, and `pixels: true` has sizes in stage pixels. For sparks, streams of light and swarms take `flyingDrops`, `stream` and `swarm` of `vizmatic/parts`. Call `seen(hit, surface)` so that things hide them and they light things. `flies(spot(p))` is their picture, for a reflection.
- `samples` is 16, and 4 in a draft. Flat parts get fewer. With a wide aperture, `random` or `glossy`, use `{ film: 16, most: 64 }`, or 48 and more. `shutter` is 1 / 96, around the time of the frame. `tone` is 'film' for light and 'plain' for paint, or 'neutral'. `exposure`, `glare` (0.04 for light), `vignette`, `grain`. `mostLight: 8` limits the light of one sample against white specks. Leave it out where a flame, the sun or hot metal is in the picture.
- Camera moves: `camera: cameraPath([[0, wide], [c.cue('the bell'), near]], { shake: (t) => hit(t, 4, { size: 0.01 }) })`. A pose is `{ eye, target, lens, roll, center, focus, aperture }`, and what it leaves out is that of the pose before. No jump, no overshoot, no stop on the way, and a hand that breathes by a part of the distance (`hand: 0` is a tripod). Do not write a camera flight, a breath or a shake of your own. `solid3d({ camera })` takes the same camera.
- Things that jump, swing or take a blow: `snap(t, at)`, `settle(t, at)`, `swing(t, at)`, `hit(t, at)` with `{ life, size }`. At rest they are exact, so the picture is drawn one time.
- The same for each shader goes in the film: `film({ shader: { shutter: 1 / 60, grain: 0.06, vignette: 0.3 } })`, also in `narrated`.
- A helper that passes options on has the types of the library: `uniforms?: ShaderOptions['uniforms']`, `camera?: ShaderOptions['camera']`, `lights?: readonly Light3D[]`, `font?: FontFamily`. Spread them into your own with no cast: `as never` hides real mistakes.
- Cost: run `vizmatic film film.ts --cost` before a long render, and after each change of a shader. It says how long one frame of each shot takes at the quality of the movie, what takes the time (GPU, JavaScript, transfer, marks, encoder), the samples that were drawn, and what half of the samples and of the steps bring. It estimates the whole render. `--frame 12.5` measures one moment, `--every 20` is a quick look, and `--most-cost 1.2` ends with an exit code when a frame takes longer. A `*` says that other programs used the GPU, so the number is too high, and a `?` is over the budget for that reason: measure again. A picture in brackets is at rest, and a render draws it one time. Give each shader a `name` for the report. Look at `throughAir` with `shadow` in it first (give `shadow` 8 steps there), and return early in `map` when a place is far from a thing. One frame should take less than a second. Do not time stills in a loop of your own: a still starts a browser and compiles the shader, and the GPU is slow from rest.

Library. The camera: `time`, `size`, `pixel`, `eye`, `focus`, `aperture`, `UP`, `Ray(origin, direction)`, `Hit { found, t, p, n, id }`, `Surface { color, rough, metal, glow }`, `surface(color, rough[, metal])`, `Window { at, x, y, color, panes, bar }`, `height(p)`, `plan(p)`, `place(plan, h)`, `footprint(t)`, `fine(t, size)` (1 near, 0 where the detail is finer than a pixel), `random(k[, stream])`, `spot(p)`, `ray(at)`, `seen(hit, s[, left])`, `fromScreen(c)`, `toScreen(c)`, `luma(c)`, `heat(kelvin)`.
Noise: `hash`, `hash2`, `hash3` (0 to 1), `noise` (-1 to 1), `valueNoise` (0 to 1), `fbm(p[, octaves])` (-0.6 to 0.6), `tile(p[, wide])` (fbm, noise, cells, finer noise, in one read), `tileFbm(p, octaves[, wide])`, `ridges(p, octaves)` (0 to 1), `voronoi(p)` (near, edge, id).
Distances: `sdSphere`, `sdBox`, `sdRoundBox(p, half, r)`, `sdCylinder(p, r, h)`, `sdCone(p, r1, r2, h)`, `sdCapsule(p, a, b, r)`, `sdTorus(p, R, r)`, `sdEllipsoid(p, r)`, `sdCircle`, `sdSegment`, `smin(a, b, k)`, `smax(a, b, k)`, `extrude(d, z, h)`, `revolve(p, o)`, `carve(body, letters, below, depth)`, `raise(body, letters, below, height)`, `turn(p, angle)`, `repeat(p, cell)`, `cover(d)`.
Rays: `march(ray[, far[, steps[, true]]])` (with `true`, a ray that runs out of steps beside a surface is not a hit), `marchLand(ray, far, steps)`, `ground(ray, height)`, `hitBall(ray, at, r)`, `hitBox(ray, low, high)`, `hitCapsule(ray, a, b, r)`, `hitTube(ray, a, b, r)` (flat ends), `hitRound(ray, a, b, r1, r2)`, `inBox(ray, low, high, t0, t1)`, `nearer(a, b)` (two hits, or two `vec2` of a map), `normal(p[, step])`, `shadow(p, toLight[, far, soft[, steps]])`, `shadowTo(p, lamp, radius)`, `landShadow(p, toLight, far, soft)`, `occlusion(p, n[, reach])`, `thin(p, n, depth)`, `nearRay(ray, p)`, `glossy(direction, n, rough, k)`, `bumped(n, p, scale, amount)`.
Light: `shade(s, hit, ray, toLight, light)`, `lamp(s, hit, ray, at, color, reach)`, `spotlamp(s, hit, ray, at, aim, cone, color, reach)`, `around(s, hit, ray, top, side, below)`, `window(at, x, y, color[, panes, bar])`, `windowSeen(w, p, d, rough[, way])` (in a mirror), `windowLight(w, p, n)` (on a place), `windowShade(s, hit, ray, w)` (both), `windowShadow(w, p)`, `sky(d, toSun)`, `stars(d, amount)`, `moon(d, toMoon, radius)`, `fresnel(cosine, f0)`, `reachOf(distance, reach)`.
Air and water: `fog(ray, t, density, falloff)`, `lampAir(ray, t, at, radius)`, `throughAir(ray, t, steps)`, `snowfall(ray, t, amount)`, `sparks(ray, t, at, count, speed, life)`, `waves(p, time, amount, footprint)`.
