/**
 * What each part is, for the catalog and for `vizmatic objects`: one record beside the code, in the shape of a `CatalogRecord`. The
 * options come from the types, and the film of each record is in `catalog/examples`.
 */

export interface PartRecord {
    /** The export of `vizmatic/parts`. */
    readonly name: 'studio' | 'stillWater' | 'block' | 'castBell' | 'coatFigure'
    readonly kind: 'world' | 'thing' | 'person'
    readonly group: string
    /** The version that it came with. */
    readonly since: string
    readonly module: string
    readonly title: string
    /** The shortest use that shows its shape. */
    readonly call: string
    /** One sentence: what it is, and when to take it. */
    readonly summary: string
    /** Other words that a person would search for, with commas. */
    readonly tags: string
    /** More of what it does, and traps. One fact for each. */
    readonly notes: readonly string[]
    readonly related: readonly string[]
    readonly needs: readonly 'gpu'[]
    readonly guide: readonly [page: string, heading: string]
}

/** What all of them have. */
const OF_ALL = { group: 'Parts', since: '0.12.0', module: 'vizmatic/parts', needs: ['gpu'], guide: ['parts', 'The parts of the library'] } as const

export const PART_RECORDS: readonly PartRecord[] = [
    {
        ...OF_ALL, name: 'studio', kind: 'world', title: 'Bright room with a window', call: "shader({ camera, parts: [studio({ light: 'day' }), block({ words: ['HELLO'] })] })",
        summary: 'A bright, quiet product studio with a plaster wall, a soft floor and a window at the side: take it for explainers where things on a table must be clear.',
        tags: 'studio, product, room with a window, interior, indoors, white, table, plaster, window light, soft shadows, sun, morning, evening, explainer, infinity cove, table top',
        notes: ['The sun that comes through the middle of the window comes to the middle of the room, so stand the things there.', 'size: 3 is for a person, and 1 is for things of some decimeters.', 'sun: 0 is an overcast day, where all shadows are soft.', 'White things need a floor that is a little darker. The default is.', 'The wall is at y = 1.5 times the size. A view from the front is the best one, and from the side the room goes over into its light.'],
        related: ['block', 'castBell', 'coatFigure', 'stillWater', 'shader'],
    },
    {
        ...OF_ALL, name: 'stillWater', kind: 'world', title: 'Still water in fog', call: "shader({ camera, parts: [stillWater({ light: 'gold' }), coatFigure()] })",
        summary: 'Still water to the horizon in fog, with the sun or the moon behind it, which mirrors all that stands in it: take it for a calm, wide picture with few things.',
        tags: 'lake, sea, fog, mist, morning, sunrise, sunset, moon, night, mirror, reflection, calm, horizon, silhouette',
        notes: ['The water is at z = 0. A thing that goes under it stands in it.', 'Put something dark near the camera, or the picture has no black.', 'A sun in front of the camera makes silhouettes. Turn it with sun for things that must show their color.'],
        related: ['studio', 'coatFigure', 'castBell', 'shader'],
    },
    {
        ...OF_ALL, name: 'block', kind: 'thing', title: 'Blocks with words', call: "shader({ camera, parts: [studio(), block({ words: ['The', 'quick', 'fox'], edges: ['1', '2', '3'] })] })",
        summary: 'Blocks of porcelain, wood or metal with a raised or carved word on the face and a second line on the front edge: take them for tokens, cards, keys and labels.',
        tags: 'token, card, key, label, tile, name plate, letters, word, number, porcelain, ceramic, wood, steel, brass, row, grid',
        notes: ['Call it in the film, because it measures the words. block(...).row has the places of the row, and block(...).widths how wide each block is.', 'A place can have word, edge, width, relief, paint, glow, color, ink, edgeColor and edgeInk. With scale: 0 it is not there. paint from 0 to 1 paints the front edge, and relief from 1 to 0 lets a word sink.', 'A place can show another word at another time, when the word is in words.', 'With more than 32 blocks, their places are read one time for a frame, so they have no motion blur.', 'One sheet has room for 256 different words.'],
        related: ['studio', 'castBell', 'shader'],
    },
    {
        ...OF_ALL, name: 'castBell', kind: 'thing', title: 'Cast bells', call: "shader({ camera, parts: [studio(), castBell({ words: ['AURORA'], green: 0.6 })] })",
        summary: 'Cast bells with a raised word, moldings, a crown and a clapper, from new bronze to green with age: take them for a thing with weight and a name.',
        tags: 'bell, bronze, brass, verdigris, patina, church, tower, ring, cast, name, hot metal, foundry',
        notes: ['It looks to -y. A place can have word, swing, clapper, green and heat. swing turns it around its ring, at 1.22 of its height.', 'It hangs from nothing: give it a beam of your own.', 'A long word is smaller, so that all of it is seen from one side.', 'Metal needs a world with a bright and a dark side to mirror.'],
        related: ['studio', 'stillWater', 'shader'],
    },
    {
        ...OF_ALL, name: 'coatFigure', kind: 'person', title: 'A person in a long coat', call: 'shader({ camera, parts: [stillWater(), coatFigure({ at: [0, 0, 0] })] })',
        summary: 'A person in a long coat, from behind or from the side, that breathes, shifts its weight and looks around: take it for scale and for someone who sees what we see.',
        tags: 'person, people, human, figure, man, woman, coat, hood, hat, stranger, crowd, walker, silhouette, from behind',
        notes: ['Never from in front: it has no eyes. Its hands are gloves with no fingers.', 'With no turn it looks to +y, away from most cameras.', 'A place can have look, weight, walk, step, reach, color and head. Put many persons into one part, with a place for each.', 'walk: 1 with a step that grows by 1 for each 1.37 meters is a walk.'],
        related: ['stillWater', 'studio', 'figure3d', 'shader'],
    },
]
