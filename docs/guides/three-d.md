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

| Material | What it does |
|---|---|
| `color`, `rough`, `metal` | The color, how rough it is from 0 to 1, and how much it is a metal. |
| `through` | How much light goes through it, such as a cloth with the sun behind it. |
| `texture(u, v, time)` | Multiplies the color at a place: a weave, grain, a label. |
| `clear(u, v, time)` | How much a clear material covers: glass, smoke, a propeller in motion. |
| `glow`, `shadow` | Light of its own. With `shadow: false`, it throws no shadow. |
| `catcher` | It shows only the shadow that falls on it, in its color: a ground that is in the picture behind. |

- `eye`, `target`, `lens`, `roll` and `center` are the camera. `sun`, `sky`, `fog` and `exposure` are the light. Each of them can be a function of the time.
- A surface that looks to the sun has the color that you give it. With `tone: 'film'`, the scene has the contrast of a film, and takes a stronger sun.
- Give the light the direction and the color of the picture behind the solids. Without that, they look pasted in.
- `soft` is how soft the edge of a shadow is, and `corners` is how dark corners are and how far that reaches. Both are in units of the scene, so set them for a scene that is very large or very small.
- `scene.stagePoint([x, y, z])` is `[x, y, scale]`: the place of a point on the stage, and how many pixels one unit is there, for a label or a spark. It is null for a point behind the camera.
- A scene of solids is a node: it fades, blurs, moves and blends as another node does. A node that you add to it is drawn over the picture.
- `detail` is the pixels of the picture for each pixel of the stage. The default of 2 is sharp at 3840 by 2160. Use `detail: 1` for a movie at 1920 by 1080, or for a draft.
- The picture is made on one core, and the same numbers give the same picture. On an Apple M5 Max with other load, the sample above takes 0.8 seconds for each frame at the default detail. Things that fill a frame of 3840 by 2160 take 1.8 seconds, and 0.7 seconds at `detail: 1`.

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
