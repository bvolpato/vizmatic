---
title: 3D
nav: 3D
section: Motion
order: 4
description: A 3D scene is a node. It projects meshes, curves, and points to vector paths on every frame, so a browser and an export draw the same picture.
---

## A scene and a camera

`scene3d(options)` creates a view. Add 3D objects to it, and add the scene to the stage. `phi` is the angle down from straight overhead, and `theta` is the rotation around the vertical axis. Both live on the timeline.

```film paired label="A wave-like surface turns under a rotating camera"
import { axes3d, fadeIn, film, scene3d, surface } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.6, unit: 130 }))
    view.add(axes3d({ x: [-3, 3], y: [-3, 3], z: [-1, 2] }))
    const hill = surface((x, y) => Math.sin(x) * Math.cos(y), {
        x: [-3, 3], y: [-3, 3], resolution: 36, colors: ['blue', 'teal', 'yellow'],
    })
    view.add(hill)
    s.play(fadeIn(hill))
    s.play(view.orbit({ theta: 1.4 }, { duration: 4 }))
})
```

## A film camera

`phi`, `theta` and `distance` turn a scene like an object in a hand. For a place that a viewer is in, give the camera an `eye` and a `target`, and fly it. The eye and the target move on straight lines, and the lens keeps its length. An eye as a function of the progress is a curved way.

```film paired label="The camera flies along a street of posters and looks back"
import { film, gridPlane3d, group, panel3d, rect, scene3d, text } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const view = s.add(scene3d({ eye: [0, -9, 1.6], target: [0, 0, 1.4] }))
    view.add(gridPlane3d({ x: [-6, 6], y: [-8, 8] }))
    const sign = (word: string, color: string) => group(rect(420, 520, { fill: color, stroke: 'ink' }), text(word, { font: 'serif', size: 150, color: 'bg' }))
    view.add(panel3d(sign('one', 'blue'), { at: [-1.8, -2, 1.4], facing: [1, -0.6, 0], width: 2 }))
    view.add(panel3d(sign('two', 'yellow'), { at: [1.8, 1, 1.4], facing: [-1, -0.6, 0], width: 2 }))
    view.add(panel3d(sign('three', 'pink'), { at: [-1.8, 4, 1.4], facing: [1, -0.6, 0], width: 2 }))
    s.play(view.fly({ eye: [0, -3, 1.6], target: [0.4, 4, 1.4] }, { duration: 2.5 }))
    s.play(view.fly({ eye: (u) => [3.5 * u, -3 - 3 * u, 1.6 + 2.5 * u], target: [0, 1, 1.2] }, { duration: 2.5 }))
    s.wait(0.5)
})
```

- `eye`, `target` and `lens` of `scene3d` can also be functions of the time, for a camera that always moves. `fly` goes on from where it is.
- `fly` ends a `spin` that is on. After `fly`, `orbit` goes around the target with the same lens.
- Straight over its target, the camera has no heading of its own. It keeps the one that it came with. A way that goes past that point on the other side turns the picture around, so go past it at one side.
- A scene with an `eye` has no fog. With `fog`, it starts as far from the camera as the first target is.

## Panels

`panel3d(drawing)` puts a drawing of the stage on a plane: a poster on a wall, a page that turns, a card that flies. The drawing keeps its own timeline, so a text on a panel can be written. `at` is the place of its middle, and `facing` is the direction that its front looks to: `[0, -1, 0]` is a wall, and `[0, 0, 1]` is a floor. `width` is its width in units of the scene. Each of `at`, `facing` and `up` can be a function, for a panel that moves.

```film paired label="A card turns around and shows its back"
import { circle, film, group, panel3d, rect, scene3d, text, Value } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const view = s.add(scene3d({ eye: [0, -7, 1], target: [0, 0, 0] }))
    const angle = new Value(0)
    const front = group(rect(420, 600, { radius: 24, fill: 'surface', stroke: 'yellow', width: 6 }), circle(110, { fill: 'yellow', stroke: null }))
    const back = group(rect(420, 600, { radius: 24, fill: 'blue', stroke: 'ink', width: 6 }), text('the back', { font: 'serif', size: 110, color: 'bg' }))
    view.add(panel3d(front, { back, width: 2.5, facing: () => [Math.sin(angle.value), -Math.cos(angle.value), 0] }))
    s.play(angle.to(Math.PI), { duration: 1.6 })
    s.wait(0.6)
})
```

A page of a book lies on a table, stands up, and lies down on the other side. Its first direction decides where its top is, so nothing jumps on the way.

```film paired label="A page of a book turns over"
import { film, group, panel3d, rect, scene3d, text, Value } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const view = s.add(scene3d({ eye: [0, -5, 5], target: [0, 0, 0.4] }))
    const page = (words: string) => group(rect(400, 560, { fill: 'surface', stroke: 'ink' }), text(words, { font: 'serif', size: 90 }))
    view.add(panel3d(page('page 1'), { at: [-1, 0, 0], facing: [0, 0, 1], width: 2 }))
    view.add(panel3d(page('page 4'), { at: [1, 0, 0], facing: [0, 0, 1], width: 2 }))
    const turn = new Value(0)
    view.add(panel3d(page('page 2'), {
        back: page('page 3'), width: 2,
        at: () => [Math.cos(turn.value), 0, Math.sin(turn.value) + 0.01],
        facing: () => [-Math.sin(turn.value), 0, Math.cos(turn.value)],
    }))
    s.wait(0.3)
    s.play(turn.to(Math.PI), { duration: 2 })
    s.wait(0.5)
})
```

- Without `back`, the other side is the drawing from behind. `cull: true` leaves that side out.
- `lit: true` gives a panel the light of the scene.
- A panel that the camera flies past is cut at the camera. So a floor can go under it, and a wall can go past it.
- A panel is one place in the order of the scene: the middle of what is in front of the camera. A large floor needs a negative `bias`, so that what stands on it is drawn after it.
- When a panel turns past straight up, give `up` as a function. Without it, the top of the panel changes sides there.
- `fadeIn`, `grow`, `rotate` and `indicate` work on a panel, and `grow` and `rotate` stay in its plane. `panel.blur(12)` puts it out of focus. Layers, blurs and mattes work in its drawing.
- `panel.bounds()` is the box of a panel on the stage. A node in a panel has the place that it has in the drawing, so `word.center` and `word.bounds()` are not where the viewer sees the word. In the drawing they are right: add a connector, a callout or a box to the drawing of the panel.
- A thing on the stage that takes its place from a node of a panel stops the build: `connector`, `callout`, `braceLabel`, `surroundingBox`, `beside`, `place`, `moveTo`, `nextTo` and `alignTo`. So do verbs that draw on the stage, such as `circumscribe`, `flash`, `impact`, `morph` and `focusOn`. A point such as `word.center` has no such check, so take a point of the scene: `view.stagePoint([x, y, z])`.
- A panel draws shapes and texts. It has no images, lights or particles. Put a light on the stage, at `view.stagePoint([x, y, z])`. A radial gradient stays round, so it looks right on a panel that looks at the camera.

## Surfaces

`surface(f)` draws a height field. `parametricSurface(fn, u, v)` draws any shape from two parameters, and `sphere(radius)` draws a sphere. Faces sort from back to front on every frame, and they shade from a light you can move.

```film paired label="A shaded torus turns slowly"
import { fadeIn, film, parametricSurface, scene3d } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const view = s.add(scene3d({ phi: 1, theta: 0.4, unit: 170 }))
    const torus = parametricSurface((u, v) => [
        (2 + 0.8 * Math.cos(v)) * Math.cos(u),
        (2 + 0.8 * Math.cos(v)) * Math.sin(u),
        0.8 * Math.sin(v),
    ], [0, Math.PI * 2], [0, Math.PI * 2], { resolution: 36, colors: ['purple', 'blue'] })
    view.add(torus)
    s.play(fadeIn(torus))
    s.play(view.orbit({ theta: Math.PI }, { duration: 5 }))
})
```

## Solids

`scene3d` draws surfaces and lines as vector marks. `solid3d` draws solid things as a picture: each pixel has its own depth and its own light, so parts go through each other in the right order, a round thing is round, and things throw shadows. Use it for an object that must look real, such as a machine, a tool or a place.

```film paired label="A brass top turns on a wooden disc and throws a shadow"
import { film, mesh3d, part3d, pose3d, rig3d, solid3d } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0.1 }, (s) => {
    const brass = { color: '#c98d3c', metal: 1, rough: 0.28 }
    const wood = { color: '#8a5a33', rough: 0.5, texture: (u: number, v: number) => 0.85 + 0.15 * Math.sin(v * 40 + Math.sin(u * Math.PI * 4) * 2) }
    const scene = solid3d({ eye: [0, -6, 3], target: [0, 0, 0.5], lens: 1500, sun: { from: [-0.6, -0.5, 0.9] } })
    const disc = part3d(mesh3d.lathe([[0, 0], [2.2, 0], [2.2, 0.08], [0, 0.1]]), wood)
    const body = part3d(mesh3d.lathe([[0, 0.1], [0.9, 0.9], [0.8, 1.1], [0.14, 1.25], [0.1, 1.7], [0, 1.72]]), brass)
    const bar = part3d(mesh3d.box(0.1, 1.2, 0.08, 0.02), brass, pose3d({ at: [0, 0, 1] }))
    scene.add(disc, rig3d([body, bar], (t) => pose3d({ turn: [0.16 * Math.cos(t * 3), 0.16 * Math.sin(t * 3), t * 12] })))
    s.add(scene)
    s.wait(3)
})
```

A part is a mesh with a material and a place: `part3d(mesh, material, pose)`. A rig is parts that move together: `rig3d([a, b], pose)`. A place is a `pose3d`, or a function of the time of the film that gives one. `pose3d(seat, { turn })` is a chain of places, and the last one is done first.

| Maker | What it makes |
|---|---|
| `mesh3d.box(width, depth, height, bevel)` | A box, with edges that catch the light. |
| `mesh3d.ball(radius)`, `mesh3d.capsule(a, b, ra, rb)` | A ball, and a limb between two points. |
| `mesh3d.tube(points, radius, { flat })` | A tube along points. The radius can be a function of the way along it. |
| `mesh3d.lathe(profile)` | A shape that turns around the z axis, from points of `[radius, height]`. |
| `mesh3d.sheet((u, v) => [x, y, z], nu, nv)` | A surface with two sides, such as a cloth. |
| `mesh3d.loft(sections)` | A skin around closed rings of points. |
| `mesh3d.extrude(path, depth)` | A flat shape with a depth, such as a letter. |
| `mesh3d.merge(mesh, [mesh, pose])` | Meshes as one. |
| `mesh3d.paint(mesh, ([x, y, z]) => color)` | A color at each point of a mesh. |

| Material | What it does |
|---|---|
| `color`, `rough`, `metal` | The color, how rough it is from 0 to 1, and how much it is a metal. |
| `through` | How much light goes through it, such as a cloth with the sun behind it. |
| `texture(u, v, time)` | Multiplies the color at a place: a weave, grain, a label. |
| `clear(u, v, time)` | How much a clear material covers: glass, smoke, a propeller in motion. |
| `glow`, `shadow` | Light of its own. With `shadow: false`, it throws no shadow. |
| `glass` | Glass: what is behind it shows, and it mirrors lights at full strength. |
| `mirror` | How much of the scene a flat part shows as a mirror. See [A product shot](#a-product-shot). |
| `catcher` | It shows only the shadow that falls on it, in its color: a ground that is in the picture behind. |

The color and the numbers of a material can be functions of the time: `{ color: (t) => mix(t), glow: (t) => t }`.

- `eye`, `target`, `lens`, `roll` and `center` are the camera, with `focus` and `aperture`. Or give one camera: `solid3d({ camera })` takes what `shader({ camera })` takes, such as a [`cameraPath`](shaders.md#a-camera-through-poses) with the breath of a hand. `sun`, `sky`, `fog` and `exposure` are the light. Each of them can be a function of the time.
- A surface that looks to the sun has the color that you give it. With `tone: 'film'`, the scene has the contrast of a film, and takes a stronger sun.
- Give the light the direction and the color of the picture behind the solids. Without that, they look pasted in.
- `soft` is how soft the edge of a shadow is, and `corners` is how dark corners are and how far that reaches. Both are in units of the scene, so set them for a scene that is very large or very small.
- `scene.stagePoint([x, y, z])` is `[x, y, scale]`: the place of a point on the stage, and how many pixels one unit is there, for a label or a spark. It is null for a point behind the camera.
- A scene of solids is a node: it fades, blurs, moves and blends as another node does. A node that you add to it is drawn over the picture.
- `detail` is how fine the textures are, and how fine the picture of the CPU is, in pixels for each pixel of the stage. The default of 2 is sharp at 3840 by 2160. Use `detail: 1` for a movie at 1920 by 1080, or for a draft.

### Who draws it

The GPU of a browser draws solids: the preview draws them live, and an export starts one Chrome, Edge or Chromium that nobody sees. A film does not change for it. The CPU can draw them too, on one core. Its picture has the same light, the same colors and the same shadows, and it is the picture that the tests judge by.

One of the two draws all the solids of a render, and one line of the output says which one and why:

| What is there | Who draws |
|---|---|
| A browser with a GPU | The GPU. |
| A browser with no GPU | The CPU. A film with `aperture`, `air`, `field3d` or two lamps with a shadow is drawn in the browser, which is right and slow. |
| No browser | The CPU, and the line says what is left out. A film with `field3d` or two lamps with a shadow stops, and so does its check. |
| A browser that does not start | Nobody. The browser has a second try, and then the command stops. |

`--solids cpu` or `--solids gpu` chooses for `vizmatic film` and `vizmatic check`, with no other way: a browser that is not there then stops the command. In the folder of a narrated film, `render.solids` in `film.json` chooses for each step.

The GPU has more time for a picture, so it shows more:

| | On the GPU | With no GPU |
|---|---|---|
| Edges | 16 samples for each pixel, as many as 24 where something is far out of focus, and as many as 48 where something is fast. | `smooth` by `smooth` samples. |
| Shadows | Each lamp with `shadow: true` throws one, and a large lamp is many points of light. A shadow of the sun is sharp where it starts. | One lamp throws one. A scene with more stops with a message. |
| Metal and other smooth things | They show the things around them, where the picture has them. | They show the sky. |
| `glass` | A closed mesh, such as a ball, bends the light that comes through it. | What is behind it shows where it is. |
| `aperture`, `air` and `field3d` | Yes. | `aperture` and `air` are left out. A field stops with a message. |
| A blur of `shutter` | Lamps and their shadows move too. | The shadow of a lamp is the one at the time of the frame. |

On an Apple M5 Max with a load average of 45, a scene of 211,000 triangles with three lamps that throw shadows takes 0.09 to 0.13 seconds for each frame at 1920 by 1080, and more than four times as long at 3840 by 2160. Another program that uses the GPU makes it slower. A machine of 160,000 triangles in the sun takes 0.01 to 0.02 seconds. The first frame takes a second more, for the shaders. A `texture` is a function of the film, and not of the GPU, so its values are made on the CPU, one time for what is seen of it. A texture that names the time, `(u, v, t) => ...`, is made again for each frame, so use it for small things. A texture of `u` and `v` alone is looked at in 512 places for each frame, and is made again when a value there is another one. A change that is smaller than that, such as one digit on a screen, can be missed: name the time, `(u, v, t)`, for a texture that changes.

### Focus and air

With an `aperture`, what is nearer or farther than the target is soft, as in a photograph, and a small light that is out of focus is a disc. `air` is haze that light shows in: the beam of a lamp, the light of a window, a lamp with a glow around it.

```film paired label="A lamp shines through haze, and the far pillars are soft"
import { film, mesh3d, part3d, pose3d, solid3d, type Vec3 } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0.2, background: '#020408' }, (s) => {
    const { ball, lathe, sheet } = mesh3d, stone = { color: '#8d8577', rough: 0.8 }
    const pillar = lathe([[0.3, 0], [0.3, 0.1], [0.2, 0.2], [0.18, 3], [0.3, 3.1], [0.3, 3.3]], { sides: 48 })
    const hall = solid3d({
        eye: (t) => [0.4 + t * 0.06, -5, 1.4], target: [0, 2, 1.3], lens: 1400, detail: 1, tone: 'film', sun: null,
        sky: { top: '#1c2434', horizon: '#141a26', ground: '#0a0a0a', strength: 0.4 },
        lights: [{ at: [0, 1.4, 3.4], reach: 8, color: '#ffd8a0', strength: 2, size: 0.12, shadow: true, aim: [0, 1.4, 0], cone: 0.9 }, { at: [0, 8, 1.6], reach: 12, color: '#7fb0ff', size: 0.3, shadow: true }],
        air: { sight: 30 }, focus: [0, 1.4, 0.4], aperture: 0.04,
    })
    hall.add(part3d(sheet((u, v): Vec3 => [u * 14 - 7, v * 20 - 7, 0], 2, 2), { color: '#4a4640', rough: 0.4 }), part3d(ball(0.4), { color: '#c8ced8', metal: 1, rough: 0.2 }, pose3d({ at: [0, 1.4, 0.4] })))
    for (let i = 0; i < 10; i++) hall.add(part3d(pillar, stone, pose3d({ at: [i % 2 ? 1.8 : -1.8, Math.floor(i / 2) * 2.2 - 1, 0] })))
    s.add(hall)
    s.wait(3)
})
```

- `aperture` is how wide the lens is open, as a radius in units of the scene. With none, all things are sharp. `focus` is what is sharp: a point of the scene, or a distance from the eye. It defaults to the target. The two mean the same as in the camera of a `shader`.
- `air: true` is a light haze. `sight` is how far one sees in it, `color` is its color, and `strength` is how much light shows in it. `height` keeps it near the ground at z = 0, `uneven` is slow clouds in it, and `ahead` is how bright it is when the eye looks to the lamp.
- A lamp with `aim` and `cone` has a beam in the air. With `shadow: true`, things cut the beam.
- The blur of the lens and the shutter have from 16 to 48 samples for each pixel. `samples` sets them: a number, or `{ film: 64, draft: 8 }`.

### Fields

A thing that is not made of flat sides, such as clay, rock, a drop or foam, can be a distance in GLSL: `field3d({ distance, material, bound })`. It is in the same world as the meshes: it hides them, they hide it, and the lamps and the shadows are the same.

```film paired label="A drop of metal turns over a floor"
import { field3d, film, floor3d, pose3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0.2, background: '#030406' }, (s) => {
    const drop = field3d({
        distance: `float map(vec3 p) {
    float d = sdSphere(p, 0.6);
    for (int i = 0; i < 4; i++) {
        float a = float(i) * 1.57 + turn;
        d = smin(d, sdSphere(p - vec3(cos(a), sin(a), 0.4 * sin(a * 2.0)) * 0.75, 0.28), 0.3);
    }
    return d;
}`,
        uniforms: { turn: (t) => t * 1.2 }, bound: 1.3, material: { color: '#d8a24a', metal: 1, rough: 0.2 },
    }, pose3d({ at: [0, 0, 1.2] }))
    s.add(solid3d({ ...studio3d({ size: 2.6 }), eye: [1.4, -4.4, 2], target: [0, 0, 1], lens: 1700, detail: 1 }).add(floor3d(), drop))
    s.wait(3)
})
```

- `distance` is an expression, such as `'sdTorus(p, 1.0, 0.3)'`, or functions with one that is `float map(vec3 p)`. `p` is a place of the body, and z is up. The GLSL library of `shader` is there.
- `bound` is how far the body goes from its middle, or two corners of a box. What is outside of it is cut off, and a tight one is faster.
- `paint` is the color at a place: `'mix(vec3(1.0), vec3(0.4, 0.2, 0.1), step(0.0, noise(p * 8.0)))'`. The color of the material is multiplied by it.
- `uniforms` are numbers, lists of two to four numbers, and colors. Each of them can be a function of the time. The GLSL has `time` too.
- `steps` is the most steps of a ray, and `step` is the part of the distance that it goes in one. Use `step: 0.7` where a distance is too long, as after a twist, or where holes show.
- A field has no `texture`, `clear`, `glass` or `mirror`. It can be in a rig, and it blurs with the `shutter`.

### Lamps

`sun` is far away. A lamp has a place: `lights: [{ at, reach }]`. Its light falls off with the distance, and it is gone at its `reach`. At a third of the reach, a surface that looks to the lamp has its own color.

```film paired label="A lamp on a table lights a room and throws soft shadows"
import { film, mesh3d, part3d, pose3d, solid3d, type Vec3 } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0.3 }, (s) => {
    const { ball, box, lathe, sheet } = mesh3d
    const paint = { color: '#a98a68', rough: 0.95 }, wood = { color: '#5a3a22', rough: 0.45 }
    const bulb: Vec3 = [0.5, 1.1, 1.15], flicker = (t: number) => 1 + 0.06 * Math.sin(t * 9) * Math.sin(t * 23)
    const room = solid3d({
        eye: [0.3, -4.2, 1.7], target: [0.1, 1, 0.8], lens: 1500, detail: 1, tone: 'film', sun: null,
        sky: { top: '#26304a', horizon: '#1a1e2c', ground: '#12100e', strength: 0.25 },
        lights: [(t) => ({ at: bulb, reach: 5, strength: 2 * flicker(t), size: 0.1, shadow: true, within: [[-2, -2, 0], [2, 2, 2.6]] })],
    })
    room.add(
        part3d(sheet((u, v) => [u * 4 - 2, v * 4 - 2, 0], 2, 2), wood), part3d(box(4, 0.1, 2.6), paint, pose3d({ at: [0, 2, 1.3] })), part3d(box(0.1, 4, 2.6), paint, pose3d({ at: [-2, 0, 1.3] })),
        part3d(lathe([[0.2, 0], [0.05, 0.1], [0.05, 0.78], [0.5, 0.78], [0.5, 0.82], [0, 0.82]]), wood, pose3d({ at: [0.5, 1.1, 0] })),
        part3d(ball(0.06), { color: '#ffe3b0', glow: (t) => 4 * flicker(t) }, pose3d({ at: bulb })),
        part3d(lathe([[0.1, 0.82], [0.02, 0.88], [0.02, 1.1]]), { color: '#c79a4a', metal: 1, rough: 0.25 }, pose3d({ at: [0.5, 1.1, 0] })),
        part3d(ball(0.3), { color: '#b8372e', rough: 0.35 }, pose3d({ at: [-0.8, 0.6, 0.3] })),
        part3d(box(0.5, 0.5, 0.9, 0.02), { color: '#4a6078', rough: 0.6 }, pose3d({ at: [1.3, 1.3, 0.45], turn: [0, 0, 0.4] })),
    )
    s.add(room)
    s.wait(3)
})
```

- `color`, `strength` and `reach` are the light. `size` is how large the thing is that gives it: a large lamp has a soft light, a large mirror of itself, and a soft shadow.
- A lamp goes through walls, unless it has a shadow. `within` is two corners of a box that its light stays in, such as the walls of a room. `aim` and `cone` are for a lamp with a shade, or a spot.
- `shadow: true` throws a shadow. On the GPU, each lamp can. With no GPU, one lamp of a scene can. Its shadow is sharp next to the thing that throws it, and soft far from it. A part that glows throws none, so a bulb can be at the place of its lamp.
- `bounce` is how much of the light comes back from the things around, so that the back of a thing is not black. It is 0.1 without it. It is light from everywhere near the lamp, so it goes through walls, also with a shadow. `within` keeps it in a room.
- A lamp does not draw itself. Put a part with a `glow` at its place. The `bloom` of the film gives it a halo. A lampshade is a part with `through`.
- `sun: null` is a scene with no sun. A lamp, and the list of lamps, can be a function of the time.

### Many things

A tensor, a wafer, racks, or a cloud of points is many things of one mesh. `instances3d(mesh, material, count, (i, t) => ...)` draws them: each has a place, and can have a `color` and a `glow`. Give null for one that is not there.

```film paired label="Two thousand cells light up as a wave goes over them"
import { film, floor3d, instances3d, mesh3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0.3, background: '#030406' }, (s) => {
    const side = 48
    const cells = instances3d(mesh3d.box(0.08, 0.08, 0.05), { color: '#22384c', rough: 0.35 }, side * side, (i, t) => {
        const x = (i % side - (side - 1) / 2) * 0.1, y = (Math.floor(i / side) - (side - 1) / 2) * 0.1
        const wave = Math.pow(0.5 + 0.5 * Math.sin(Math.hypot(x, y) * 3 - t * 4), 5)
        return { at: [x, y, 0.1 + 0.2 * wave], color: [50 + 160 * wave, 150, 255, 1], glow: 0.9 * wave }
    })
    s.add(solid3d({ ...studio3d({ size: 5 }), eye: [2.4, -6.4, 3.4], target: [0, 0, 0.1], lens: 1600, detail: 1 }).add(floor3d(), cells))
    s.wait(3)
})
```

On an Apple M5 Max with a load average of 25, a block of 1,000, 10,000 and 50,000 boxes on a ground takes 0.36, 0.53 and 0.61 seconds at 1920 by 1080, and the ground alone takes 0.24. Balls take up to two times as long. `mesh3d.box` with no bevel is the fastest mesh. A ball and a box with a bevel take a simpler mesh where they are small. What is behind the camera, off the picture or behind a nearer thing is left out.

### Blur

`rig3d(parts, pose, { shutter: 1 / 50 })` blurs a rig that moves or turns, and `shutter` on the scene blurs all that moves, also by a move of the camera. The time is in seconds: 1 / 50 is a normal camera at 24 or 30 frames a second, and 0.1 is the most.

```film paired label="A fan turns fast, and its light stays where it is"
import { film, floor3d, mesh3d, part3d, pose3d, rig3d, solid3d, studio3d, type Vec3 } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0.2, background: '#030406' }, (s) => {
    const { lathe, loft } = mesh3d, TAU = Math.PI * 2
    // A blade from the hub out: thin sections that turn and go back as they go out.
    const blade = loft(Array.from({ length: 14 }, (_, i) => {
        const u = i / 13, r = 0.3 + u * 0.8, twist = 0.8 - u * 0.35, chord = 0.15 + 0.18 * Math.sin(u * 2.3)
        return Array.from({ length: 16 }, (_, k): Vec3 => {
            const a = -k / 16 * TAU, q = Math.cos(a) * chord, turn = (q * Math.cos(twist) + 0.14 * u * u) / r
            return [r * Math.cos(turn), r * Math.sin(turn), Math.sin(a) * 0.02 + q * Math.sin(twist) * 0.8]
        })
    }))
    const blades = Array.from({ length: 7 }, (_, i) => part3d(blade, { color: '#5a6474', rough: 0.35, metal: 0.3 }, pose3d({ turn: [0, 0, i / 7 * TAU] })))
    const hub = part3d(lathe([[0.3, -0.14], [0.32, 0.12], [0.26, 0.18], [0, 0.18]]), { color: '#c8ced8', metal: 1, rough: 0.25 })
    const light = part3d(lathe([[0.325, 0], [0.325, 0.04]]), { color: '#58a8ff', glow: 2 })
    const fan = rig3d([...blades, hub, light], (t) => pose3d({ turn: [0, 0, -t * t * 14] }), { shutter: 1 / 50 })
    const scene = solid3d({ ...studio3d({ size: 2.4 }), eye: [0.4, -3.6, 2.6], target: [0, 0, 0.5], lens: 1700, detail: 1, lights: [{ at: [2.4, 1, 2], reach: 6, color: '#ffc58a', size: 0.4 }] })
    s.add(scene.add(floor3d({ radius: 7 }), rig3d([fan], pose3d({ at: [0, 0, 0.6], turn: [0.25, 0, 0] }))))
    s.wait(3)
})
```

A frame has up to 48 moments of the time that the shutter is open, and with no GPU up to 16. What moves has the light of its place at each of them, and its pixels spread along their way to the next one. So a highlight stays where the light is, and a fast thing is a smear and not a row of copies. Each part of the picture has as many moments as the fastest thing there needs, and all that is there is in each of them. So a slow thing hides a fast one and shows it again, as in a camera. The shadow of the sun is a smear too. A thing that goes less than a pixel in that time costs nothing.

- A cut of the camera, a thing that jumps to another place and a thing that comes have no double picture. The frame has only the moments on its side of the cut.
- Many things (`instances3d`) go in a line from the start to the middle of that time, and from there to the end.
- With no GPU, the shadow of a lamp is the one at the time of the frame.
- With no GPU, the time of a frame goes up with the part of the picture that moves. On an Apple M5 Max with a load average of 25, the fan above then takes 4.2 seconds for a frame at 1920 by 1080, at two seconds of the film. A frame at 3840 by 2160 in which the camera moves past a fan over a mirror takes 10.8 seconds, and 1.3 gigabytes of memory.

Use the blur of a rig for the thing that turns fast. The shutter of an export (`--motion-blur`) blurs the whole film, and takes more frames of it. With `--quality high` or `master`, which have it, the two add up. The `--shutter` of the CLI is for that one: it is a share of a frame, from 0 to 1, and not seconds.

### A product shot

`studio3d()` is the light of a studio: a soft key light, a dark sky, and a `rim`, which is a light behind the thing that gives it a bright edge. `floor3d()` is a dark floor that shows the scene as a soft mirror and fades out, so give the film a background near black. Give both the size of the thing: `studio3d({ size: 4 })` is for a thing about 4 units wide, and `floor3d({ radius: 12 })` goes three times as far.

- `rough` and `mirror` of the floor are how soft its mirror is and how much it shows. The mirror is sharp where a thing stands on it and soft far from it. A flat part can have a `mirror` of its own. The mirrors of a scene are in one plane.
- `rim: { color, strength, from }` sets the light behind the thing. With no `from`, it is behind it for each camera.
- With no GPU, thin edges that are very bright need `smooth: 3`, or a larger `detail`.
- What gives light in a mirror or a lamp is light in plain numbers, so a small thing with a `glow` of 2 to 5 is as bright in the floor as it should be.

## People

`figure3d(options)` is a person for a scene of solids. It is dressed and posed in a few lines. Its body is one skin around a skeleton, so a knee is cloth that bends. A person stands at `at`, in meters, and looks to -y, which is to the camera of most scenes. Its left side is +x.

```film paired label="A woman in a coat walks to a man, who turns his head to her and waves"
import { figure3d, figurePoses, film, mesh3d, part3d, pose3d, solid3d } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const scene = solid3d({ eye: [0, -5.4, 1.3], target: [-0.1, 0, 0.92], lens: 2250, detail: 1, soft: 0.025, corners: { reach: 0.06 }, sun: { from: [-0.7, -0.8, 1] } })
    const floor = part3d(mesh3d.box(40, 40, 0.1), { color: '#3a4152', rough: 1 }, pose3d({ at: [0, 0, -0.05] }))
    const she = figure3d({ wear: 'coat', body: 'woman', hair: 'bun', walk: { path: [[-2.4, 0.4, 0], [-0.8, 0, 0], [0.2, -0.1, 0]] } })
    const he = figure3d({
        wear: 'shirt', tie: true, hair: 'side', glasses: 'square', at: [1.3, 0, 0], turn: -0.7,
        pose: figurePoses([[1.4, 'stand'], [1.9, (t) => ({ base: 'wave', phase: t * 1.6 })], [3, (t) => ({ base: 'wave', phase: t * 1.6 })], [3.6, 'stand']]),
        look: (t) => she.spot('head', t),
    })
    s.add(scene.add(floor, she, he))
    s.wait(4)
})
```

| Option | What it is |
|---|---|
| `wear` | `'suit'`, `'vest'`, `'shirt'`, `'t-shirt'`, `'sweater'`, `'hoodie'`, `'coat'`, `'lab coat'` or `'dress'`. `colors: { top, bottom, shirt, tie, shoes, belt, hat, band }` changes its colors, and `tie` adds a tie. |
| `body`, `age`, `height`, `build` | `'man'` or `'woman'`, the years, the meters, and from -1, slim, to 1, heavy. A child has the proportions of a child, and an old person has gray hair. |
| `hair`, `hairColor`, `beard`, `hat`, `glasses`, `skin` | The head. The message of a wrong name lists the names. |
| `face` | `'soft'`, the default, is a sculpted face with no drawn eyes, brows and lips. The way that the head is turned says where a person looks. `'drawn'` has them. |
| `pose` | A name, joints, or a function of the time that gives one. |
| `walk` | A path on the floor: `{ path, from, to, run, arms }`, or a `walk3d`. It says where the person is, so `at` and `turn` do not go with it. |
| `hands`, `feet`, `look` | Points of the scene that a hand, a foot or the head goes to. Each one can be a function of the time, and null lets go. |
| `detail` | 1 is for a person near the camera, 0.4 is for one in a crowd, and 2 is for a close shot of a hand or a face. |

The poses are `stand`, `walk`, `run`, `sit`, `type`, `write`, `reach`, `point`, `present`, `carry`, `read`, `phone`, `think`, `talk`, `wave`, `cheer`, `look up`, `push`, `climb`, `kneel` and `lie`.

- A pose with joints starts from a pose by name: `{ base: 'sit', head: [0.3, 0, 0], rightHand: { at: [-0.2, -0.4, 1.1], shape: 'point' } }`. Its places are in meters of a person of 1.75 m, from the middle between the feet. `pelvis`, `chest` and `head` are how far the part leans forward, leans to the left, and is turned to the left.
- `phase` is where `walk`, `run`, `type`, `write`, `talk`, `wave`, `cheer`, `push` and `climb` are in their cycle: `pose: (t) => ({ base: 'type', phase: t })`. `seat` and `desk` are the heights of the furniture.
- `figurePoses([[0, 'stand'], [1, 'point'], [2, 'point'], [2.8, 'stand']])` goes from pose to pose, and holds one that comes twice. `blendPoses(a, b, u)` is between two poses.
- `walk3d(path, { from })` is a walk whose feet do not slide: each step has its place on the floor, and a step is as long as the person is large. Read when it ends with `walk.to`. At a corner that is too sharp or too short to walk around, the person stops and turns on the spot. A run is for a distance: in a close shot, a foot of a run moves by up to 3 cm while it stands. With `arms: 'carry'`, the hands stay where that pose has them.
- A hand target is a point, or `{ at, fingers, palm, elbow, shape, weight }`. `shape` is `'rest'`, `'open'`, `'fist'`, `'hold'`, `'grip'`, `'point'`, `'pinch'`, `'type'` or `'thumb'`. A `weight` that grows takes the hand there.
- `who.hold('right', thing)` puts a thing in a hand, and `who.hold('both', box)` between the two palms. `who.grip('right')` and `who.between()` are those places for a prop: `prop3d.phone({ place: who.grip('right') })`.
- `who.spot('head', t)` is a place of the person in the scene: `head`, `eyes`, `chest` or `hips`, or the `hand`, `foot`, `knee`, `elbow` or `shoulder` of a side, such as `left hand`. It is right in a rig too. A thing that is in more than one place is where it was put last, in a rig or in the scene. A rig that mirrors a thing or lays it flat, for a reflection or a shadow, does not count. When the place of the mirror moves, put the mirror around the rig of the person, or make it before that rig. For two places, use a `clone()`.
- The place of a person is the floor between its feet. A man is 1.78 m high, a woman 1.66 m, and a child as high as its age. For `sit`, `type` and `write`, the place is the floor under the hips, the seat is 0.46 m high, and a desk is 0.74 m high. So a person on a `prop3d.chair` has the `at` and the `turn` of the chair.
- A person at a desk sits at its front and looks to +y: `figure3d({ pose: 'type', at: [0, -0.5, 0], turn: Math.PI })` for a desk at `[0, 0, 0]`. The hands go to `laptop.spot('left hand', t)` and `laptop.spot('right hand', t)`.
- `who.clone()` is another person of the same look, with copies of what it holds.
- A person breathes. With `alive: false`, it is still.
- A person has about 14,000 triangles. The first person of a look takes about a second to make. After that, its skin takes about 2 milliseconds of a frame.
- The skirt of a dress is made for a person that stands, walks or sits. It pulls out of its shape in `climb` and in `lie`.

## Props

`prop3d` has things for films about computing, mathematics and stories, with the size of the real thing in meters. Each one stands on the ground at `at`, looks to -y, and is turned by `turn`. Its moving parts are numbers from 0 to 1, or functions of the time.

```film paired label="A lamp and a book on a desk: the book opens, and a die lands on five"
import { film, mesh3d, part3d, prop3d, smoothstep, solid3d } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const scene = solid3d({ eye: [0.12, -1.75, 1.5], target: [0.02, 0, 0.93], lens: 2100, detail: 1, soft: 0.012, corners: { reach: 0.04 }, sun: { from: [-0.6, -0.5, 1] } })
    const top = 0.74
    scene.add(
        part3d(mesh3d.box(12, 12, 0.02), { color: '#2d3344', rough: 1 }),
        prop3d.desk(),
        prop3d.lamp({ at: [-0.36, 0.12, top], turn: 0.7 }),
        prop3d.book({ at: [-0.02, 0, top], turn: 0.1, open: (t) => smoothstep((t - 0.4) / 1), page: (t) => Math.max(0, t - 1.6) * 0.8 }),
        prop3d.die({ at: [0.32, -0.14, top], size: 0.04, face: 5, roll: { start: 1, duration: 1.4, from: [0.5, 0.4, 0.4] } }),
        prop3d.chip({ at: [0.36, 0.1, top], scale: 2, turn: -0.4, work: (t) => smoothstep(t - 1) }),
    )
    s.add(scene)
    s.wait(4)
})
```

| Props | Names, with what moves |
|---|---|
| Computing | `chip` (`work`), `gpu` (`spin`, `glow`), `serverRack` (`load`, `alarm`), `laptop` (`open`, `screen`), `monitor` (`screen`), `keyboard` (`press`), `phone` (`screen`), `robotArm` (`reach`, `open`), `robot` (`head`, `arms`, `mood`, `roll`), `battery` (`charge`) |
| A room | `desk` (`drawer`), `chair` (`spin`), `lamp` (`glow`, `bend`), `book` (`open`, `page`), `paperStack` (`height`), `envelope` (`open`, `letter`), `shelf`, `filingCabinet` (`drawers`), `door` (`open`) |
| Machines | `gear` (`spin`), `lever` (`pull`), `dial` (`value`), `gauge` (`value`), `key`, `lock` (`open`, `key`), `vault` (`open`, `wheel`), `balance` (`lean`), `funnel` (`fill`), `conveyor` (`move`), `crate` (`open`), `parcel` (`open`) |
| Small things | `die` (`face`, `roll`), `coin` (`flip`, `height`, `spin`), `card` (`show`, `bend`), `bulb` (`glow`), `flask` (`fill`, `bubbles`), `magnifier`, `telescope` (`up`, `around`) |
| Places | `tree` (`kind`, `wind`), `house` (`glow`, `door`), `train` (`roll`), `trafficLight` (`show`) |

- `spin` is a count of turns. `glow` is how bright a light is, from 0 to 1, and `light` is its color. `head`, `bend`, `up` and `around` are turns in radians.
- `prop.spot('keys', t)` is a named place on a prop, as a point of the scene: a hand target for a person, or the place of a light. It is right in a rig and in a hand too, as for a person. `prop.spotNames` lists the names.
- `prop.size` is `[width, depth, height]`, with its `scale`. `propSizes3d.desk` is the size and the spots of a desk with no options.
- A screen shows a color, `'code'`, `'terminal'`, `'chart'`, `'chat'` or `'off'`, a function `(x, y, time) => [red, green, blue]`, or a drawing of the stage: `prop3d.monitor({ screen: group(panel, text('42')) })`. Do not add that drawing to the stage. A drawing for a screen has shapes and texts, with their dashes, clips, mattes, glows, blurs and blends, and no images. One that does not change is painted one time.
- `place` puts a prop in a place that moves, such as a hand, and `at` and `turn` are then in that place.
- Two gears of one `module` fit when their middles are `(teeth + teeth) * module / 2` apart and at one height, and one turns `-teeth / teeth` of the other. Beside a gear with 18 teeth of 0.02 at `[0, 0, 0]`, one with 12 is at `[(18 + 12) * 0.02 / 2, 0, (18 - 12) * 0.02 / 2]`.
- A prop is a part as any other: put it in a `rig3d`, hide it with `visible`, or scale it. Props of one kind share their meshes. `prop.clone()` is another one, and `copy.pose = pose3d({ at: [2, 0, 0] })` moves it.
- The glow of a lamp, a bulb or a screen does not light other things. Put a light of the scene at its spot.

Each prop has the middle of its foot at its place, on the ground. These are the sizes with no options, in meters:

| Prop | Width, depth, height | Spots |
|---|---|---|
| `chip` | 0.06 × 0.055 × 0.004 | `die`. Lies flat |
| `gpu` | 0.258 × 0.043 × 0.126 | `front`, `connector`, `top`. Stands on its connector |
| `serverRack` | 0.6 × 1 × 2 | `front`, `top`, `server 1` to `server 16`. `server 1` is the top one |
| `laptop` | 0.31 × 0.29 × 0.211 | `keys`, `left hand`, `right hand`, `screen`. `left hand` is the left of a person at its front |
| `monitor` | 0.61 × 0.17 × 0.477 | `screen` |
| `keyboard` | 0.3 × 0.109 × 0.0245 | `keys`, `left hand`, `right hand`. `left hand` is the left of a person at its front |
| `phone` | 0.0735 × 0.0117 × 0.147 | `screen`, `middle`. Stands. Hold it with `place` |
| `robotArm` | 0.48 × 0.66 × 0.85 | `hand`. `hand` moves with it |
| `robot` | 0.326 × 0.194 × 0.54 | `head`, `left hand`, `right hand` |
| `battery` | 0.1 × 0.1 × 0.214 | `top` |
| `desk` | 1.4 × 0.7 × 0.74 | `top`, `drawer`, `seat`. `seat` is where a person sits, at its front |
| `chair` | 0.64 × 0.64 × 1.16 | `seat`. A person on it looks to -y |
| `lamp` | 0.176 × 0.405 × 0.475 | `bulb`, `switch`. `bulb` moves with `bend` |
| `book` | 0.162 × 0.228 × 0.0376 | `middle`, `page`, `left hand`, `right hand`. `left hand` is the left of a reader at its front |
| `paperStack` | 0.223 × 0.31 × 0.045 | `top` |
| `envelope` | 0.22 × 0.006 × 0.11 | `middle`. Stands |
| `shelf` | 0.9 × 0.32 × 1.94 | `top` |
| `filingCabinet` | 0.46 × 0.657 × 1.32 | `top`, `drawer 1` to `drawer 4` |
| `door` | 1.16 × 0.18 × 2.18 | `knob`, `middle` |
| `key` | 0.135 × 0.049 × 0.0164 | `bow`, `bit`. Lies along x |
| `lock` | 0.056 × 0.026 × 0.0893 | `keyhole`, `bow` |
| `vault` | 2.3 × 0.546 × 2.17 | `wheel`, `middle` |
| `dial` | 0.12 × 0.033 × 0.12 | `knob` |
| `gauge` | 0.163 × 0.049 × 0.221 | `middle` |
| `lever` | 0.22 × 0.58 × 0.65 | `grip`, `top` |
| `gear` | 0.4 × 0.0645 × 0.4 | `middle`. `middle` is `(teeth / 2 + 1) * module` high |
| `balance` | 0.53 × 0.216 × 0.476 | `left pan`, `right pan`, `top`. `left pan` is at the left of the picture |
| `funnel` | 0.292 × 0.292 × 0.348 | `mouth`, `spout` |
| `conveyor` | 2.4 × 0.574 × 0.788 | `belt`, `start`, `end`. Goes to the right, +x. `belt` moves with it |
| `crate` | 0.6 × 0.6 × 0.6 | `top`, `left`, `right`. `left` is +x, as for a person that carries it and looks to -y |
| `die` | 0.016 × 0.016 × 0.016 | `top`, `middle` |
| `coin` | 0.03 × 0.03 × 0.0022 | `middle`. Lies flat |
| `card` | 0.063 × 0.088 × 0.0017 | `middle`. Lies flat |
| `bulb` | 0.06 × 0.06 × 0.111 | `light`, `top` |
| `flask` | 0.1 × 0.1 × 0.149 | `mouth`, `level`. `level` is the top of the liquid |
| `magnifier` | 0.095 × 0.224 × 0.0244 | `lens`, `handle`. Its handle is at the front |
| `telescope` | 0.725 × 1.12 × 1.43 | `eye`, `lens`. `eye` is behind it |
| `parcel` | 0.4 × 0.3 × 0.28 | `top`, `left`, `right`, `inside`. `left` is +x, as for a person that carries it and looks to -y |
| `tree` | 3.2 × 3.3 × 5 | `top` |
| `house` | 7.85 × 7.13 × 6.14 | `door`, `chimney`, `window` |
| `train` | 2.3 × 16 × 3.4 | `stack`, `lamp`, `cab`. Goes to -y. `turn: -Math.PI / 2` has it go to the left |
| `trafficLight` | 0.33 × 0.45 × 3.05 | `red`, `yellow`, `green` |

## Curves, points, and trails

`curve3d(f, from, to)` draws a curve in space. `line3d`, `vector3d`, `points3d`, and `point3d` draw marks. `trail3d(point, from, to)` keeps the recent path of a moving point, and `label3d` places text that faces the camera.

```film paired label="A helix draws itself in space"
import { axes3d, curve3d, draw, film, scene3d } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const view = s.add(scene3d({ phi: 1.15, theta: -0.8, unit: 120 }))
    view.add(axes3d({ x: [-3, 3], y: [-3, 3], z: [-3, 3] }))
    const helix = curve3d((t) => [Math.cos(t) * 2, Math.sin(t) * 2, t / 4 - 1.5], 0, Math.PI * 6, { color: 'yellow', width: 5 })
    view.add(helix)
    s.play(draw(helix, { duration: 3 }))
    s.wait(0.6)
})
```

For a place that is made of distances and light, such as carved stone, fog, terrain, water or a sky, see [Pictures from GLSL](shaders.md).

## Vector marks and solids

`scene3d` uses no GPU: each frame projects the 3D objects to ordinary paths. The same code paints to a canvas in the browser and to a rasterizer during export, so the two match. Large meshes cost more than they would on a GPU. Keep `resolution` near what the frame needs, because a mesh of 40 by 40 cells is 1600 faces. `solid3d` is a picture that a GPU draws, see [Who draws it](#who-draws-it).

Browse [SVD: reorient, stretch, reorient](../film/svd-3d.html) and the [films showcase](../films.html) for full-length spatial and mathematical animations, including 3D singular value decomposition, optimization landscapes, and strange attractors.
