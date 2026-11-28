---
title: Text and math
nav: Text and math
section: Motion
order: 2
description: Text and equations are real vector glyphs. Handwrite them, stagger them, or morph one equation into another, term by term.
---

## Text

`text(content, options)` lays out a block of glyphs. The node's position is the middle of the block.

```film paired label="A serif headline and a smaller sans line write themselves"
import { film, text, write } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const head = s.add(text('Every glyph is a path.', { font: 'text-serif', size: 170 }).at(0, -80))
    const body = s.add(text('So every letter can move.', { size: 62, color: 'dim' }).at(0, 120))
    s.play(write(head), { duration: 1.6 })
    s.play(write(body), { duration: 1 })
    s.wait(0.8)
})
```

| Option | Meaning |
|---|---|
| `size` | Font size in stage units. |
| `font` | `'sans'` (Inter), `'serif'` (Instrument Serif), `'text-serif'` (Source Serif 4), `'mono'` (JetBrains Mono), or `'noto'`. Defaults to the font of the film, which is `'sans'` unless `film({ font })` sets another. |
| `weight` | `400`, `600`, or `700`. `'sans'` has all three, and `'text-serif'` has 400 and 600. A family that has no file for a weight uses its regular. |
| `italic` | Use the italic of the family. |
| `color` | A look token, CSS color, or gradient. |
| `align` | `'left'`, `'center'`, or `'right'` inside the block. |
| `anchor` | The point that `.at(x, y)` places: `'left'`, `'center'` (the default), or `'right'`. |
| `maxWidth` | Wrap to this width. |
| `leading` | Line height as a multiple of size. |
| `tracking` | Extra letter space as a fraction of size. |

`.at(x, y)` places the middle of a text block. For a label that starts or ends at a known x, such as a row of a table or the name of an axis, set `anchor`. The y of the point does not depend on the letters, so labels with different anchors on one `y` share a baseline.

```ts
import { text } from 'vizmatic/stage'

const metric = text('latency', { size: 32, anchor: 'right' }).at(-20, 0)   // ends at x = -20
const value = text('5.0 ms', { size: 32, anchor: 'left' }).at(20, 0)       // starts at x = 20
```

Use `'text-serif'` for sentences, labels, and numbers. Its strokes stay visible when a film plays at phone size, and it keeps `1` and `l`, and `O` and `0`, easy to tell apart. It also sits well next to TeX. Use `'serif'` for short titles at a large size. It is narrow and has fine strokes, and it has no Greek letters or math symbols.

To use one font in a whole film, set it once: `film({ font: 'text-serif' }, (s) => { ... })`. Every `text()` with no `font` then has that font, and so has each label that an object draws. The Objects guide lists the texts that stay in mono.

### A font of your own

`registerFont` brings a font to a film and gives it a name. Call it at the top of the film file:

```typescript
import { film, registerFont, text } from 'vizmatic/stage'

registerFont('poster', new URL('./fonts/Anton-Regular.ttf', import.meta.url))
registerFont('letter', {
    400: new URL('./fonts/Letter-Regular.otf', import.meta.url),
    700: new URL('./fonts/Letter-Bold.otf', import.meta.url),
    italic: new URL('./fonts/Letter-Italic.otf', import.meta.url),
})

export default film({ font: 'letter' }, (s) => {
    s.add(text('IMPOSSIBLE', { font: 'poster', size: 200 }))
})
```

- The name works in each place that takes a font: `text()`, an object, `film({ font })`, `narrated({ font })`, `sceneKit({ font })` and `textWidth`.
- A font is a TrueType (`.ttf`) or an OpenType (`.otf`) file, as a `URL`, a path, or bytes. The engine does not read WOFF, WOFF2 or CFF2. A variable TrueType font gives its default instance, so make a static instance for another weight or width, such as with `fonttools varLib.instancer`.
- The engine places glyphs by their advance and by their kerning, from the GPOS table or from the `kern` table of an older font. It does not apply ligatures or contextual forms.
- `vizmatic preview` serves a font that is in the folder of the film, or in a folder of it, and builds the film again when the font file changes.
- A name is one font for all the films of a page. Another file with the same name takes its place.
- A font at an `http` address needs the network. It stops the build when `VIZMATIC_OFFLINE=1` is set, or when it does not answer in 10 seconds.
- Keep the font file with the film source. Check that the license of the font lets you use it in a film and put it in the repository.

If a font does not have a character, the engine draws that character with the next bundled font. `'serif'` tries Source Serif 4 first. Then every family tries Noto Sans and Noto Sans Math. If no bundled font has the character, the engine draws an empty box and `vizmatic check` reports `film.missing_glyph`.

Glyphs are in `node.chars`. `node.find('word')` returns the glyphs of a fragment, so you can color or animate one word. `node.font` is the family that the text is set in.

```film paired label="One word turns yellow inside a sentence"
import { film, recolor, text } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const line = s.add(text('Look at this word.', { font: 'text-serif', size: 170 }))
    s.wait(0.5)
    s.play(...line.find('this').map((glyph) => recolor(glyph, 'yellow')))
    s.wait(1)
})
```

## Equations

`tex(source, options)` typesets TeX with a bundled engine, so you do not install LaTeX. The output is vector glyphs in the Computer Modern style.

```film paired label="The quadratic formula handwrites itself"
import { film, tex, write } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const eq = s.add(tex('x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}', { size: 130 }))
    s.play(write(eq, { duration: 2.4 }))
    s.wait(1)
})
```

The math engine is a separate download of about 1.6 MB in the browser. It loads only when a film first calls `tex`.

## Selecting terms

`eq.part('b^2')` returns the glyphs of a fragment. `eq.parts('x')` returns every occurrence. Use them to color a term or point at it.

```film paired label="Two terms of an equation change color"
import { film, recolor, tex } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const eq = s.add(tex('a^2 + b^2 = c^2', { size: 170 }))
    s.wait(0.4)
    s.play(...eq.part('a^2').map((glyph) => recolor(glyph, 'teal')))
    s.play(...eq.part('b^2').map((glyph) => recolor(glyph, 'orange')))
    s.wait(0.8)
})
```

## Derivations

`morphMatching` matches glyphs by what they are. A line of a derivation can grow out of the line before it.

```film paired label="An equation is solved over three morphs"
import { film, morphMatching, tex, write } from 'vizmatic/stage'

export default film({ fps: 30 }, (s) => {
    const step = (source: string) => tex(source, { size: 170 })
    const a = s.add(step('2x + 3 = 11'))
    const b = step('2x = 11 - 3')
    const c = step('2x = 8')
    const d = step('x = 4')
    s.play(write(a))
    s.play(morphMatching(a, b))
    s.play(morphMatching(b, c))
    s.play(morphMatching(c, d))
    s.wait(0.8)
})
```

## Handwriting

`handwriting(text, options)` is a text that a pen writes. The engine finds the way of a pen through the middle of each letter of the font, so the ink appears where the pen is. Use a script font, which a film brings with `registerFont`. With no font of its own and no font of the film, the letters are the italic of `serif`.

```typescript
const note = handwriting('I am an enthusiast,\nbut not a crank', { font: 'script', size: 80, anchor: 'left' }).at(-700, 0)
note.hold(dipPen())
s.play(note.write())
```

| Call | What it does |
|---|---|
| `note.write()` | Brings the text to the stage and writes the rest of it. The default length is `note.seconds`, the time that an unhurried hand needs. `write(note)` does the same. |
| `note.progress` | The part that is written, from 0 to 1, as a value: `s.play(note.progress.to(0.5))`. A motion of it brings the text to the stage. |
| `note.range('not a crank')` | The part of the writing that some words are: `{ from, to }`. Use it to follow a voice. |
| `note.hold(pen)` | Puts a pen at the point of the writing while the text is written. The origin of the pen is the point of its nib. You can turn and scale the pen first. |
| `note.ink(0.4)`, `note.tip(0.4)` | The ink as a path, and the place of the pen, at a part of the writing. |

A range is words of the text, letter for letter, from the border of a word to the border of a word. When the text has the words at several places, give the place: `note.range({ words: 'the', occurrence: 1 })`. The first place is occurrence 0.

```typescript
const note = s.add(handwriting('I am an enthusiast, but not a crank', { font: 'script', size: 80 }))
const crank = note.range('not a crank')
s.play(note.progress.to(crank.from, { duration: 4 }))
s.wait(1)
s.play(note.progress.to(crank.to, { duration: 2 }))
```

`dipPen({ length, angle, color, nib })` is a pen with a steel nib and a wooden holder. The option `written` gives the part that is written when the text comes to the stage: a text with `written: 0` is empty until it is written, so `fadeIn` shows nothing of it. `color()`, `fill()` and `recolor()` change the ink.

The engine knows how a hand writes the letters, the digits and the common signs of Latin text: where each one starts, in which direction the pen goes, and which stroke is first. An accent comes after its letter. A letter that it does not know is written from its shape: from the top and the left, with few lifts. The pen is slow in curves and at the ends of a stroke, and it rests between words. Letters that touch in the font join without a lift, and their dots and bars come after the letters that they are joined to. `vizmatic check` does not read handwriting as a text: check its size and its place by eye. A character that no font has stops the build.

## Readouts

`decimal(read, options)` draws a number that follows a function of the timeline. Use the `mono` font so digits do not jump.
