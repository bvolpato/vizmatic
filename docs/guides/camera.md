---
title: Camera
nav: Camera
section: Motion
order: 3
description: The camera is a node. Move it, zoom it, or turn it with the same animations as anything else.
---

## Move and zoom

`s.camera` is a node. Its position is the point at the center of the frame. Its `sx` property is the zoom.

```film paired label="The camera zooms into one dot, then pulls back"
import { dot, film, Node, seq, to } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    for (let i = 0; i < 40; i++) {
        s.add(dot(14, i % 7 ? 'dim' : 'yellow').at(-760 + (i % 8) * 216, -360 + Math.floor(i / 8) * 180))
    }
    const look = (x: number, y: number, zoom: number) =>
        to(s.camera, (c: Node) => c.at(x, y).set('sx', zoom), { duration: 1.4 })
    s.play(seq(look(-112, -180, 4), look(0, 0, 1)))
})
```

## Keep titles in place

A pinned node ignores the camera. Use `.pin()` for titles, captions, and readouts that stay on the screen.

```film paired label="A grid slides under a pinned title"
import { film, Node, plane, text, to } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    s.add(plane({ unit: 160 }))
    s.add(text('This title is pinned.', { font: 'text-serif', size: 120 }).at(0, -380).pin())
    s.play(to(s.camera, (c: Node) => c.at(700, 300).set('sx', 1.6), { duration: 2 }))
    s.wait(0.5)
})
```

## Turn the view

Set `rotation` on the camera to turn the view.

```film paired label="The view rotates a quarter turn around the center"
import { film, Node, plane, to } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    s.add(plane({ unit: 200 }))
    s.play(to(s.camera, (c: Node) => c.set('rotation', Math.PI / 2), { duration: 2 }))
    s.wait(0.5)
})
```

Stroke widths scale with the zoom, as if the camera moved closer. For a line that keeps its screen width at every zoom, use a pinned node or set the width from the zoom in a `dynamic` drawing.

## Cuts

`shots` puts pictures on the stage one after the other. Each one is there until the next one, with a cut on a frame.

```film paired label="Three pictures, with two cuts"
import { circle, film, rect, shots, text } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const page = (color: string, word: string) => [rect(1920, 1080, { fill: color, stroke: null }), circle(330, { stroke: 'ink', width: 8 }), text(word, { font: 'serif', size: 190 })]
    shots(s, [
        [0, () => page('#16324a', 'wide')],
        [1.2, () => page('#4a2a16', 'near')],
        [2.2, () => page('#1d3a24', 'hands'), 'the hands'],
    ], { end: 3.4 })
})
```

- A shot is a time, a function that makes its nodes, and a name. Without a name, it has its number.
- The function runs when a frame needs the shot, so a shot that no frame shows costs nothing: a still of a film with a hundred shots makes one of them. A render makes the shots that it shows before its first frame, so a fault stops it then. The function can run again, after a font that it needs is loaded.
- The function makes nodes. It puts nothing on the timeline, and it changes nothing that is on the stage: a call that does stops the film. What moves in a shot is a function of the time, as the camera and the uniforms of a [shader](shaders.md) are. For nodes that a play moves, give the nodes in place of the function, and play beside the list: `shots(s, [[0, wide], [3, near]], { end: 6 })`, and then `s.at(3, () => s.play(draw(near)))`.
- The last shot stays until `end`, or to the end of the film. Without `end`, something else must make the film long enough, such as `s.wait(3)`. A shot that no frame shows stops the film.
- What the film puts on the stage after the call is over the pictures, and what it puts there before is behind them.
- The shots have their names in the [check](cli.md#vizmatic-check), in the manifest of a render, and on a [contact sheet](cli.md#vizmatic-film). `--every shot` writes a still of each one. In a program, `compiled.shots` is the list: `{ name, start, end }`.

In a narrated film, a scene has `c.shots`, with the [spoken phrases as times](narrated-films.md#shots).

## A camera in space

The camera of the stage moves over flat things. A picture in space has a camera of its own: [`cameraPath`](shaders.md#a-camera-through-poses) goes through poses for a `shader` and for `solid3d`, and [`fly`](three-d.md#a-film-camera) is for `scene3d`.
