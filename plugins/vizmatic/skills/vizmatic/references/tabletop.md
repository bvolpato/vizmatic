# Tabletop: a clear explainer from plain things

`tabletop(s, { things })` from `vizmatic/tabletop` is for a film that explains how a thing works: text is cut into blocks, a number is looked up, values go through a layer, shares add up to 100 %. The film is a list of plain things in stage pixels. The library draws it in two views: flat marks (`VIZMATIC_TABLETOP=flat`, or `view: 'flat'`) and solid things with light and a camera. Both have one layout. The shot `wide` shows it as the flat view does, and the default shot shows it from a chair, so what is far is lower in the frame and smaller. The guide is `docs/guides/tabletop.md`, and the types have all options.

```ts
import { film, snap } from 'vizmatic/stage'
import { tabletop, type TableThing } from 'vizmatic/tabletop'

export default film({ fps: 30, bloom: 0 }, (s) => {
    tabletop(s, {
        materials: 'porcelain', place: 'daylight', light: [[0, 'morning'], [6, 'gold']],
        strip: { parts: ['cut', 'number', 'choose'], at: [0.4, 3, 6] },
        pictures: [
            { things: (t, { row, cut, go }): TableThing[] => [
                { kind: 'heading', step: 1, text: 'Cut the text' },
                ...cut(row(['The', 'cat', 'sat'].map((text, i) => ({ text, num: ['464', '3797', '3332'][i]!, painted: go(3 + i * 0.3) }))), (i) => snap(t, 0.8 + i * 0.4)),
            ] },
            { at: 6, by: 'along', things: [{ kind: 'bars', id: 'next', x: 0, y: 280, w: 900, h: 400, unit: '%', values: [{ name: 'on', value: 61 }, { name: 'in', value: 24 }, { name: 'by', value: 15 }] }] },
        ],
        spotlight: [[8, 'next'], [10, null]],
    })
    s.wait(11)
})
```

## Work in this order

1. **The state first.** Write the true numbers and test them with `assertEqual`. Then write `things(t)`: which thing is where, and when. Every number on the screen comes from the data.
2. **The flat view.** `VIZMATIC_TABLETOP=flat npx vizmatic film my-film.ts --every 2 --sheet` takes seconds. Show it, or a draft of it, to a viewer. Do not go on before it is understood.
3. **The check.** `npx vizmatic check my-film.ts` finds what flashes, what is too small, too short, too much, covered, crossed, too wide, out of the frame, or too dark on the picture. A note stops nothing: it says what a shot makes small.
4. **The solid view.** Choose materials, a theme and a place, and then shots. Look at stills at full size: `npx vizmatic film my-film.ts --every 3 --out stills`.

## Rules of a clear film

- One thing happens at a time. The next one starts when the last one rests.
- What is named is the brightest: `spotlight` on its id at the word of the voice. `lit` lights one thing.
- One color means one thing in the whole film. Use the roles of ink (`'word'`, `'number'`, `'share'`, `'accent'`), and not colors.
- A thing that stays keeps its id. The same id in two pictures is the same thing, and it stays on the screen over the border.
- A number that is not known yet is an empty cell: `null`. Do not write a 0 or a question mark for it.
- A definition is a `label` with `means`, near its thing, for 2 seconds or more.
- A shot has a reason: `near` on the thing that is named, `out` to the whole, `low` on what stands. `wide` is for much text.
- In the default shot the table is seen from its side. Leave more room between rows, and put a heading where no block is before it.

## What else is there

- Kinds: `block plate label heading card paper bracket arrow ring mark row table many bars vector beam layer tower store model counter tiles socket solid`. A part has an id too: `table.2`, `bars.0`, `tower.1`.
- Materials `porcelain` and `letterpress`, themes `signal` and `warm`, places `daylight`, `workbench` and `nightHall`. They go together in any way, and each is data: `{ ...daylight, mirror: 0 }`.
- A place of your own is GLSL of the film: `placeSky`, `placeGround`, `placeFloor`, `placeMap`, `placeSkin`, `placeCards`, `placeAir`. Give each film another place, or all films look the same.
- A thing of your own is a part: `solids: { bell: { size: [200, 260], unit: 200, part: (at) => castBell({ at, height: 1 }) } }` and `{ kind: 'solid', of: 'bell' }`.
- In a narrated film, times come from `clockOf(timing)`. Put `tabletop` in each scene with the same options, and with `on: c.window.from, off: c.window.to` and `sceneFade: 'cut'`.
- Write the type on the function, `(t, kit): TableThing[] => [...]`, so that the compiler finds a wrong option.
- A thing that others go to, such as with `from`, `to` or `of`, comes before them in the list. In a shot, `of` is what the camera looks at.
- `many` says what row `i` says: `cell: (row) => [String(row), words[row]]`. One of them has room in a picture.
- Set `bloom: 0` in `film`. The picture has its own glare.
