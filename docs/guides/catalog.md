---
title: The catalog
nav: The catalog
section: Objects
order: 2
description: One index of everything that a film or a figure can use, with parameters, a picture, and an example that runs. Search it by meaning before you build an object.
---

The catalog has one entry for each thing that a film or a figure can use: an object, a chart, a material, a skin, a prop, a person, a motion, a function of GLSL, a sound, a mood of music, a look, a template, or a TSX component. A person browses it on [the catalog page](../catalog.html). A coding agent reads the same data from the command line, or as [catalog.json](../catalog.json).

## Search it

Describe what the picture must show. The search looks at the names, the tags, the summaries, the notes and the parameters, it knows other words for a word, and it forgives a wrong letter. It works without a network, and the same words give the same order on each machine.

```bash
npx vizmatic catalog                                    # The kinds, with counts.
npx vizmatic catalog search "a queue that fills up"     # One line for each hit, the best one first.
npx vizmatic catalog search storm --kind sound --limit 3
npx vizmatic catalog show requestQueue                  # All of one entry.
npx vizmatic catalog example requestQueue --out queue.ts
npx vizmatic catalog still requestQueue --out stills    # Draw the example, to look at it.
```

A search prints few lines: the id, the kind, and one sentence. The first four hits are always there. After them, hits that fit much less than the best one are left out, unless you give `--limit`. A picture comes before a sound, unless the words ask for a sound. `--kind` keeps to a kind and `--tag` to a tag. With a kind and no words, the search lists the kind.

`show` prints the line that imports the entry, its shortest use, its arguments and options with their types, defaults and ranges, notes and traps, what it needs, what a frame of it costs, its guide, and its example. `example` prints the example alone, or writes it to a file. `still` draws it. A TSX component is drawn in the dark theme.

A name of another export leads to its entry: `show overshoot` is the entry of the easings. A wrong id stops, and the message names the nearest ids.

## Read it as JSON

`vizmatic catalog search`, `vizmatic catalog show` and `vizmatic catalog` take `--json`. A hit of a search has `hasExample` in the place of the example. The whole catalog is one file: `catalog.json` on the site, and `dist/catalog.json` in the package.

```json
{
  "schemaVersion": 1,
  "version": "0.11.0",
  "kinds": [{ "kind": "object", "title": "Objects", "entries": 125, "examples": 125, "previews": 125 }],
  "paramSets": { "ShapeStyle": [{ "name": "fill", "type": "ColorInput | null" }] },
  "entries": []
}
```

| Field of an entry | What it is |
|---|---|
| `id`, `kind`, `title` | An id stays the same from one version to the next, and no two differ only by large and small letters. It is an export of `vizmatic/stage`, or a kind and a name, such as `sound/rain`, `prop3d.laptop` or `component/BarChart`. |
| `summary`, `tags`, `notes` | One sentence that says what it is and when to take it, other words for it, and more of what it does. |
| `import`, `call` | The line that imports it, and its shortest use. |
| `params`, `sets` | `name`, `type`, `default`, `range` and `about`. An argument has `argument: true`. `sets` names lists of `paramSets` that the entry takes too. |
| `example` | A whole film file, or a whole TSX frame, that runs as it is. Null when there is none yet. |
| `preview` | The still of the example, from the root of the site, with its size and its time in the film. Null when there is none. |
| `cost` | Seconds for one frame of the example at 1920 by 1080, who draws it, and on which machine. Null when the frame takes hardly longer than an empty one. |
| `needs` | `gpu`, `uv`, `font` or `node`. |
| `since`, `related`, `covers`, `guide` | The first version that has it, ids of other entries, other exports that it is about, and its guide. |

`schemaVersion` goes up when a field is renamed or removed, or when its meaning changes. A new field does not change it.

## Where the data comes from

The catalog is made from the code and from the examples, so it says what is there. The parameters, their defaults and their ranges come from the types and the comments of the code. A link to a guide is there where a heading names the entry, or where its record names the section. The sounds and the moods come from the narration tools, the GLSL from its library, and the TSX components from their own catalog. The rest is a short record beside the code.

| Entry | Its record |
|---|---|
| An export of `vizmatic/stage` | `FILM_RECORDS` in `src/stage/catalog.ts`, which `vizmatic objects` prints too. `RECORD_SETS` in `scripts/catalog/records.ts` lists the modules that have records |
| A prop, a material, a preset of particles, a look | The code says what there is, and `src/catalog/families.ts` has other words for it |
| A function of GLSL | `src/stage/gpu-glsl-library.ts` |
| A sound, a mood | `tools/narration/checks.py`, and the table of moods in the guide |
| A TSX component | `scripts/component-catalog.ts` |
| The example | `catalog/examples/<id>.ts` |

## Add an entry

1. Export the thing from `vizmatic/stage`, with a comment, and with a comment on each option. Say the default in the form `Defaults to 4.`, and the range in the form `from 0 to 1`.
2. Add its record to `FILM_RECORDS`. Write one sentence for `summary`. In `tags`, write the words that a person would use who does not know its name.
3. Write its example in `catalog/examples/<id>.ts`: a whole film of 8 to 25 lines that fills the picture and needs no other file. A first call must look good. The first line can be `// still: 1.2`, the time of the picture. Without it, the picture is near the end.
4. Run `pnpm catalog:update`. It runs the check of a film on each example that is new or changed, draws its picture, measures a frame, and notes the version. Look at each picture that it drew.
5. Run `pnpm build` and `pnpm catalog:check`. Commit the example, its picture in `docs/assets/catalog/`, and the files in `catalog/`.

```ts
import { curve, draw, film } from 'vizmatic/stage'

// An example: it has all that it needs, and its last second holds the picture.
export default film((s) => {
    s.play(draw(curve([[-760, 160], [-420, -220], [300, -180], [740, 60]], { stroke: 'teal', width: 8 })), { duration: 1.6 })
    s.wait(1)
})
```

`pnpm catalog:check` runs in CI. It runs each example as a film, and it draws a small frame of those that a processor draws fast: text, charts, systems and light. Solids and materials take seconds on a processor, and GLSL needs a GPU, so only their films run there. It prints how many entries of each kind have an example and a picture. It fails, with what to run, on each of these:

- An export of `vizmatic/stage` has no record, and no other record covers it.
- An entry of a kind that is drawn has no example: objects, charts, text, layout, materials, skins, worlds, things and people.
- An example does not run or does not draw, has no picture, or has changed after its picture was drawn. Or the picture is not the one that was drawn from it.
- Fewer entries of a kind have examples or pictures than `catalog/coverage.json` says. `pnpm catalog:update` raises these numbers, and nothing lowers them by itself.
- `dist/catalog.json` is not what the sources say. `pnpm docs:check` looks at `docs/catalog.json`.
