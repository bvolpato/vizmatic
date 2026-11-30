/** What a tabletop is, for the catalog and for `vizmatic objects`. The options come from the types, and the film of each record is in `catalog/examples`. */
import type { CatalogRecord } from '../catalog/types'

const OF_ALL = { group: 'Tabletop', since: '0.12.0', module: 'vizmatic/tabletop' } as const

export const TABLETOP_RECORDS: readonly CatalogRecord<'tabletop' | 'porcelain' | 'letterpress' | 'daylight' | 'workbench' | 'nightHall' | 'signal' | 'warm'>[] = [
    {
        ...OF_ALL, name: 'tabletop', kind: 'object', title: 'Explainer on a table', needs: ['gpu'], guide: ['tabletop', 'A first table'],
        call: "tabletop(s, { things: (t, { row }) => row(['The', 'cat', 'sat'], { on: 1, each: 0.2 }) })",
        summary: 'Plain things of an explainer on a table, with one state and two views: flat marks to test what the film teaches, and solid things in the light of a room for the film.',
        tags: 'explainer, clear film, lesson, animatic, block, token, plate, label, definition, heading, step, bracket, arrow, ring, row, table, look up, bars, probability, softmax, model, slot, tiles, socket, vector, embedding, beam, attention, layer, cache, store, counter, paper, document, strip, path of the film, camera, macro, spotlight, porcelain, letterpress',
        notes: [
            'A place is in stage pixels, and both views have one layout. VIZMATIC_TABLETOP=flat in the environment draws the flat one.',
            'vizmatic check reports what a viewer cannot read as film.tabletop: too small, too short, too many words, out of focus, covered, or out of the frame.',
            'look is what the things are made of, and place is where they are. Any two of them go together.',
            'camera has shots with names, and spotlight moves the light and the focus to the thing that is named.',
            'solids takes a thing from vizmatic/parts, or one of definePart.',
        ],
        related: ['shader', 'block', 'castBell', 'table', 'barChart', 'narrated', 'cameraPath'],
    },
    { ...OF_ALL, name: 'porcelain', kind: 'helper', title: 'Porcelain, a look of a tabletop', guide: ['tabletop', 'Looks, themes and places'], call: "tabletop(s, { look: { ...porcelain, font: poster }, things })", summary: 'White porcelain with raised letters, glossy paint and a machine of graphite, as data to copy and change.', tags: 'look, material, ceramic, white, clean, product', related: ['tabletop', 'letterpress', 'daylight'] },
    { ...OF_ALL, name: 'letterpress', kind: 'helper', title: 'Letterpress, a look of a tabletop', guide: ['tabletop', 'Looks, themes and places'], call: "tabletop(s, { look: 'letterpress', things })", summary: 'Thick paper with pressed letters, enamel and walnut, as data to copy and change.', tags: 'look, material, paper, wood, print, serif', related: ['tabletop', 'porcelain', 'workbench'] },
    { ...OF_ALL, name: 'signal', kind: 'helper', title: 'Signal colors, a theme of a tabletop', guide: ['tabletop', 'Looks, themes and places'], call: "tabletop(s, { theme: { ...signal, lit: '#7bd88f' }, things })", summary: 'What each color of a tabletop means, the same in each look: text is red, a number of the machine is cobalt, and a share is amber.', tags: 'theme, color, meaning, red, cobalt, amber, palette', related: ['tabletop', 'warm'] },
    { ...OF_ALL, name: 'warm', kind: 'helper', title: 'Warm colors, a theme of a tabletop', guide: ['tabletop', 'Looks, themes and places'], call: "tabletop(s, { theme: 'warm', things })", summary: 'Oxblood, brass and copper for a tabletop, for a film where no color has a meaning of its own.', tags: 'theme, color, brass, copper, palette', related: ['tabletop', 'signal'] },
    { ...OF_ALL, name: 'daylight', kind: 'helper', title: 'Daylight, a place of a tabletop', guide: ['tabletop', 'Looks, themes and places'], call: "tabletop(s, { place: 'daylight', light: [[0, 'morning'], [20, 'gold']], things })", summary: 'A studio of fine plaster beside a window with leaves, with a day from morning to night.', tags: 'place, studio, window, leaves, sun, morning, noon, evening, bright', related: ['tabletop', 'workbench', 'nightHall'] },
    { ...OF_ALL, name: 'workbench', kind: 'helper', title: 'Workbench, a place of a tabletop', guide: ['tabletop', 'Looks, themes and places'], call: "tabletop(s, { place: 'workbench', things })", summary: 'A bench of dark slate in a workshop, under a warm lamp, with shelves in the dark.', tags: 'place, workshop, slate, dark, lamp, evening, desk, books', related: ['tabletop', 'daylight', 'nightHall'] },
    { ...OF_ALL, name: 'nightHall', kind: 'helper', title: 'Night hall, a place of a tabletop', guide: ['tabletop', 'Looks, themes and places'], call: "tabletop(s, { place: 'nightHall', light: 'machine', things })", summary: 'A long dark hall with a floor that mirrors, pillars that go away into mist, and a machine that gives its own light.', tags: 'place, hall, dark, night, mist, pillars, mirror, moon', related: ['tabletop', 'daylight', 'workbench'] },
]
