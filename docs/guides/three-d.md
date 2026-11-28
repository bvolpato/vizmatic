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
- `panel.bounds()` is the box of a panel on the stage. A node in a panel has the bounds that it has in the drawing. So `circumscribe`, `morph`, `focusOn` and the other verbs that work with the place of a node on the stage stop at such a node. Draw the mark in the drawing of the panel.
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

## Why it uses no GPU

Each frame projects the 3D objects to ordinary paths. The same code paints to a canvas in the browser and to a rasterizer during export, so the two match. Large meshes cost more than they would on a GPU. Keep `resolution` near what the frame needs, because a mesh of 40 by 40 cells is 1600 faces.

Browse [SVD: reorient, stretch, reorient](../film/svd-3d.html) and the [films showcase](../films.html) for full-length spatial and mathematical animations, including 3D singular value decomposition, optimization landscapes, and strange attractors.
