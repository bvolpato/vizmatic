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

Rules:

- GLSL ES 3.00 with no `#version`, no `precision`, no `main` and no `gl_FragColor`. A float has a point: `2.0` and not `2`. `uniforms` and `textures` need no declaration in the GLSL.
- `vec3 light(Ray ray)` is a scene in space and needs a `camera`. `vec4 paint(vec2 at)` is a drawing on the stage, in stage pixels from the middle, with y down. Both can return `vec3` or `vec4`.
- Numbers are light: linear, with no limit at 1. A color uniform is light already. `fromScreen(vec3)` turns a color into light.
- z is up. `up: 'y'` changes that.
- `march`, `normal`, `shadow`, `shadowTo`, `occlusion`, `thin` need `float map(vec3 p)`, or `vec2 map(vec3 p)` with a number of the thing in y, which is `hit.id`. `marchLand`, `landShadow` need `float land(vec2 p)`. `throughAir` needs `float air(vec3 p)` and `vec3 airLight(vec3 p)`.
- Your own function with a name of the library takes its place.
- Uniforms: number, boolean, color, `[x, y]` to `[x, y, z, w]`, 9 or 16 numbers for a matrix, a list of those (with `nameCount`), a function of the time, or `s.value()`. Give a `Float32Array` for a list of floats, because `[a, b, c]` is a vec3.
- Textures: `letters(text, node or path)` is `float name(vec2 at)`, less than 0 inside. `picture(node, { width })` or a node is `vec4 name(vec2 at)` with its alpha multiplied in. A list of points is `vec3 name(int i)` with `nameCount`. `numbers(list, { size: [w, h] })` is `float name(vec2 uv)`.
- Points: `points: { flies: { at, color, strength, size, reach, fade } }` are small lights. Call `seen(hit, surface)` so that things hide them and they light things. `flies(spot(p))` is their picture, for a reflection.
- `samples` is 16, and 4 in a draft. Flat parts get fewer. With a wide aperture, `random` or `glossy`, use `{ film: 16, most: 64 }`, or 48 and more. `shutter` is 1 / 96, around the time of the frame. `tone` is 'film' for light and 'plain' for paint, or 'neutral'. `exposure`, `glare` (0.04 for light), `vignette`, `grain`.
- Camera moves: `camera: cameraPath([[0, wide], [c.cue('the bell'), near]], { shake: (t) => hit(t, 4, { size: 0.01 }) })`. A pose is `{ eye, target, lens, roll, center, focus, aperture }`, and what it leaves out is that of the pose before. No jump, no overshoot, no stop on the way, and a hand that breathes by a part of the distance (`hand: 0` is a tripod). Do not write a camera flight, a breath or a shake of your own. `solid3d({ camera })` takes the same camera.
- Things that jump, swing or take a blow: `snap(t, at)`, `settle(t, at)`, `swing(t, at)`, `hit(t, at)` with `{ life, size }`. At rest they are exact, so the picture is drawn one time.
- The same for each shader goes in the film: `film({ shader: { shutter: 1 / 60, grain: 0.06, vignette: 0.3 } })`, also in `narrated`.
- A helper that passes options on has the types of the library: `uniforms?: ShaderOptions['uniforms']`, `camera?: ShaderOptions['camera']`, `lights?: readonly Light3D[]`, `font?: FontFamily`. Spread them into your own with no cast: `as never` hides real mistakes.
- Cost: run `vizmatic film film.ts --cost` before a long render, and after each change of a shader. It says how long one frame of each shot takes at the quality of the movie, what takes the time (GPU, JavaScript, transfer, marks, encoder), the samples that were drawn, and what half of the samples and of the steps bring. It estimates the whole render. `--frame 12.5` measures one moment, `--every 20` is a quick look, and `--most-cost 1.2` ends with an exit code when a frame takes longer. A `*` says that other programs used the GPU, so the number is too high: measure again. Give each shader a `name` for the report. Look at `throughAir` with `shadow` in it first (give `shadow` 8 steps there), and return early in `map` when a place is far from a thing. One frame should take less than a second. Do not time stills in a loop of your own: a still starts a browser and compiles the shader, and the GPU is slow from rest.

Library. The camera: `time`, `size`, `pixel`, `eye`, `focus`, `aperture`, `UP`, `Ray(origin, direction)`, `Hit { found, t, p, n, id }`, `Surface { color, rough, metal, glow }`, `surface(color, rough[, metal])`, `height(p)`, `plan(p)`, `place(plan, h)`, `footprint(t)`, `random(k)`, `spot(p)`, `ray(at)`, `seen(hit, s[, left])`, `fromScreen(c)`, `toScreen(c)`, `luma(c)`, `heat(kelvin)`.
Noise: `hash`, `hash2`, `hash3` (0 to 1), `noise` (-1 to 1), `valueNoise` (0 to 1), `fbm(p[, octaves])` (-0.6 to 0.6), `ridges(p, octaves)` (0 to 1), `voronoi(p)` (near, edge, id).
Distances: `sdSphere`, `sdBox`, `sdRoundBox(p, half, r)`, `sdCylinder(p, r, h)`, `sdCone(p, r1, r2, h)`, `sdCapsule(p, a, b, r)`, `sdTorus(p, R, r)`, `sdEllipsoid(p, r)`, `sdCircle`, `sdSegment`, `smin(a, b, k)`, `smax(a, b, k)`, `extrude(d, z, h)`, `revolve(p, o)`, `carve(body, letters, below, depth)`, `raise(body, letters, below, height)`, `turn(p, angle)`, `repeat(p, cell)`, `cover(d)`.
Rays: `march(ray[, far[, steps[, true]]])` (with `true`, a ray that runs out of steps beside a surface is not a hit), `marchLand(ray, far, steps)`, `ground(ray, height)`, `normal(p[, step])`, `shadow(p, toLight[, far, soft[, steps]])`, `shadowTo(p, lamp, radius)`, `landShadow(p, toLight, far, soft)`, `occlusion(p, n[, reach])`, `thin(p, n, depth)`, `nearRay(ray, p)`, `glossy(direction, n, rough, k)`, `bumped(n, p, scale, amount)`.
Light: `shade(s, hit, ray, toLight, light)`, `lamp(s, hit, ray, at, color, reach)`, `spotlamp(s, hit, ray, at, aim, cone, color, reach)`, `around(s, hit, ray, top, side, below)`, `sky(d, toSun)`, `stars(d, amount)`, `moon(d, toMoon, radius)`, `fresnel(cosine, f0)`, `reachOf(distance, reach)`.
Air and water: `fog(ray, t, density, falloff)`, `lampAir(ray, t, at, radius)`, `throughAir(ray, t, steps)`, `snowfall(ray, t, amount)`, `sparks(ray, t, at, count, speed, life)`, `waves(p, time, amount, footprint)`.
