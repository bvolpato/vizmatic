---
title: Looks and color
nav: Looks and color
section: Style
order: 1
description: A look is a complete art direction. Write color names in your film, and render the same source in any look.
---

## Names, not values

Write `'yellow'` or `'ink'` in your film. Each look gives those names its own values, so one film renders correctly in every look.

```film paired label="An equation and a curve in the current look"
import { axes, draw, film, tex, write } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const graph = s.add(axes({ x: [-3, 3], y: [-1, 5], width: 900, height: 700, grid: true, labels: false }).at(-380, 0))
    const curve = graph.plot((x) => 0.5 * x * x, { stroke: 'teal', width: 6 })
    const eq = s.add(tex('y = \\tfrac{1}{2} x^2', { size: 110, color: 'yellow' }).at(520, 0))
    s.play(draw(graph.lines), draw(curve), write(eq))
    s.wait(1)
})
```

This page follows the site theme. Switch the theme at the top of the page and the film above recompiles in the other look.

## The looks

| Look | Character |
|---|---|
| `midnight` | Deep neutral black with luminous pigments. The default. |
| `paper` | Warm paper and printed ink, for articles and print. |
| `blueprint` | Drafting-table navy with cool cyan linework. |
| `chalk` | Near-black green with warm chalk, for lessons. |
| `neon` | Saturated light on pure black, for trailers. |

Choose a look in the film, or override it when you render.

```ts
import { film, text, write } from 'vizmatic/stage'

export default film({ look: 'blueprint', title: 'Plans' }, (s) => {
    s.play(write(s.add(text('Plans', { font: 'text-serif', size: 200 }))))
})
```

```bash
npx vizmatic film my-film.ts --look midnight,paper
```

## The tokens

Each look defines `bg`, `surface`, `ink`, `dim`, `faint`, `grid`, `gridStrong`, `blue`, `teal`, `green`, `yellow`, `gold`, `orange`, `red`, `pink`, and `purple`. A CSS color also works anywhere a token does, and it stays fixed across looks.

## Gradients

`colorAlong` colors a stroke along its length. `linearGradient` and `radialGradient` fill shapes. `ramp(n, a, b)` gives `n` evenly mixed colors for a list of items. Colors mix in the OKLab color space, so blends stay bright and even.

```film paired label="A curve whose color travels along its length"
import { colorAlong, draw, film, parametric } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const curve = parametric((u) => [-800 + 1600 * u, Math.sin(u * 12) * 320 * (1 - u * 0.5)], 0, 1, {
        stroke: colorAlong('blue', 'teal', 'yellow', 'orange', 'pink'), width: 12,
    })
    s.play(draw(curve), { duration: 2 })
    s.wait(0.8)
})
```

## Light

`.glow(radius)` adds soft light around one shape. A look's `bloom` lets every bright mark spill a little light across the frame. Set `bloom` on the film to change it, and use `0` to turn it off. Looks on a light ground have no bloom. For a light of its own, such as a sun, a beam or a sky, see [Light](objects.md#light).

```film paired label="A ring with a strong glow beside one with none"
import { circle, draw, film } from 'vizmatic/stage'

export default film({ fps: 30, bloom: 0.3 }, (s) => {
    const lit = circle(260, { stroke: 'yellow', width: 10 }).glow(40).at(-380, 0)
    const flat = circle(260, { stroke: 'yellow', width: 10 }).at(380, 0)
    s.play(draw(lit), draw(flat))
    s.wait(1)
})
```

## Layers

In a `group`, opacity applies to each mark. When such a group fades, the marks that are behind other marks show through. `layer` is a group that is one picture: its opacity, its blend, its blur and its matte apply to the finished picture of all its children.

```film paired label="A group and a layer at half opacity: the layer stays one picture"
import { circle, film, group, layer, rect, text, to } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const parts = (name: string) => [
        rect(620, 520, { radius: 40, fill: 'surface', stroke: 'dim' }),
        circle(150, { fill: 'yellow', stroke: null }).at(-80, -50),
        circle(150, { fill: 'blue', stroke: null }).at(90, 10),
        text(name, { size: 64 }).at(0, 205),
    ]
    const plain = group(...parts('group')).at(-400, 0), one = layer(...parts('layer')).at(400, 0)
    s.add(plain, one)
    s.play(to(plain, (n) => n.opacity(0.35)), to(one, (n) => n.opacity(0.35)), { duration: 1 })
    s.wait(1)
})
```

`.blur(radius)` puts a node and everything in it out of focus. The radius is the standard deviation in stage units, as in CSS. The most that a frame shows is 144 in a film of 1080 lines. A change of two blurs is a pull of focus.

```film paired label="Focus moves from a far layer to a near one"
import { circle, film, layer, text, to } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const back = layer(...Array.from({ length: 24 }, (_, i) =>
        circle(40 + (i * 37) % 60, { fill: i % 2 ? 'blue' : 'teal', stroke: null }).at((i * 331) % 1800 - 900, (i * 197) % 900 - 450)))
    const front = text('in focus', { font: 'serif', size: 280 }).blur(16)
    s.add(back, front)
    s.wait(0.4)
    s.play(to(back, (n) => n.blur(18)), to(front, (n) => n.blur(0)), { duration: 1.2 })
    s.wait(0.8)
})
```

`.matte(shape)` shows a node only where the shape is. The shape does not draw, it has the coordinates of the node, and it can move. Its alpha counts and its color does not, so a gradient to a clear color is a soft edge. `{ invert: true }` shows the node where the shape is not. A matte holds for the whole film, so set it before the node is on the stage, and move the shape to wipe.

```film paired label="Color that moves behind the letters of a word"
import { circle, film, layer, linearGradient, rect, text, to } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const spot = circle(260, { fill: 'yellow', stroke: null }).at(-700, 0)
    const color = layer(rect(1600, 520, { fill: linearGradient([-800, 0], [800, 0], ['blue', 'pink']), stroke: null }), spot)
    s.add(color.matte(text('MATTE', { weight: 700, size: 420 })))
    s.play(to(spot, (n) => n.at(700, 0)), { duration: 2 })
    s.wait(0.5)
})
```

- A layer costs more than a group, because the picture of its children is made first. Use it for things that overlap and fade, and not for each label.
- A blended mark in a layer blends with the marks of its layer, and not with what is behind the layer. Put the blend on the layer itself: `layer(a, b).set('blend', 'screen')`.
- `vizmatic check` reads the marks in a layer as it reads other marks. It does not read the letters of a matte as a text.
- A node that has a blur at some time of the film is one picture at each time, so nothing jumps when the blur comes to zero.
- In a narrated film, `sceneFade: 'picture'` fades each scene as one picture, and `sceneFade: 'cut'` cuts from one scene to the next.

## Make your own

A look is a plain object. Pass it as `look` on the film.

```ts
import { film, midnight, text, write, type Look } from 'vizmatic/stage'

const studio: Look = {
    ...midnight,
    name: 'studio',
    background: '#101418',
    colors: { ...midnight.colors, bg: '#101418', yellow: '#f6c945' },
}

export default film({ look: studio }, (s) => {
    s.play(write(s.add(text('Our colors', { font: 'text-serif', size: 200, color: 'yellow' }))))
})
```
