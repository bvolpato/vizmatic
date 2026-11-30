/**
 * What each part is, for the catalog and for `vizmatic objects`: one record beside the code. A test compares the options with those
 * that the part takes, and the film of each record is in `examples/parts`.
 */
import type { PartKind } from '../stage'

export interface PartParam {
    readonly name: string
    readonly type: string
    readonly default?: string
    /** The least and the largest value, such as `0 to 1`. */
    readonly range?: string
    readonly about: string
}

export interface PartRecord {
    /** The export of `vizmatic/parts`. */
    readonly id: string
    readonly kind: PartKind | 'person'
    readonly title: string
    /** The version that it came with. */
    readonly since: string
    /** The shortest use that shows its shape. */
    readonly call: string
    /** One sentence: what it is, and when to take it. */
    readonly summary: string
    /** Other words that a person would search for. */
    readonly tags: readonly string[]
    readonly params: readonly PartParam[]
    /** A whole film, from the root of the repository, and the time of its still. */
    readonly example: string
    readonly still: number
    /** Seconds for one frame of the example, 1920 by 1080, with the samples that parts have. */
    readonly cost: { readonly seconds: number; readonly by: 'gpu'; readonly on: string }
    readonly needs: readonly string[]
    readonly related: readonly string[]
    /** More of what it does, and traps. One fact for each. */
    readonly notes: readonly string[]
}

const ON = 'Apple M5 Max, with other load', NAME: PartParam = { name: 'name', type: 'string', about: 'Another name for its functions and for messages, where a picture has more than one.' }

export const PARTS: readonly PartRecord[] = [
    {
        id: 'studio', kind: 'world', title: 'Bright studio', since: '0.12.0', call: "studio({ light: 'day' })",
        summary: 'A bright, quiet product studio with a plaster wall, a soft floor and a window at the side: take it for explainers where things on a table must be clear.',
        tags: ['product', 'room', 'white', 'table', 'plaster', 'window light', 'soft shadows', 'sun', 'morning', 'evening', 'explainer', 'infinity cove'],
        params: [
            { name: 'light', type: "'day' | 'evening'", default: "'day'", about: 'The time of day. The evening has a low sun and long shadows.' },
            { name: 'wall', type: 'string', default: "'#e1dad1'", about: 'The color of the wall.' },
            { name: 'floor', type: 'string', default: "'#ddd6cc'", about: 'The color of the floor. The wall goes over into it.' },
            { name: 'side', type: "'left' | 'right'", default: "'left'", about: 'The side of the window.' },
            { name: 'sun', type: 'number', default: '1', range: '0 to 1', about: 'How much sun comes through the window. With 0 the day is overcast, and all shadows are soft.' },
            { name: 'panes', type: '[across, up]', default: '[3, 4]', range: '1 to 12', about: 'The panes of the window, whose bars throw shadows.' },
            { name: 'back', type: 'number', default: '1.5', range: '0.2 to 50', about: 'How far the wall is behind the middle, in meters.' },
            { name: 'gloss', type: 'number', default: '0.3', range: '0 to 1', about: 'How much the floor mirrors: 0 is felt, and 1 is polished stone.' },
            { name: 'size', type: 'number', default: '1', range: '0.01 to 100', about: 'How large the room is, as a factor. 1 is for things of some decimeters, and 3 is for a person.' },
        ],
        example: 'examples/parts/studio.ts', still: 4, cost: { seconds: 0.38, by: 'gpu', on: ON }, needs: ['gpu'], related: ['block', 'castBell', 'coatFigure', 'stillWater'],
        notes: ['The sun that comes through the middle of the window comes to the middle of the room, so stand the things there.', 'White things need a floor that is a little darker. The default is.', 'A gloss over 0.6 shows the things in the floor, and costs a second ray for each of its samples.'],
    },
    {
        id: 'stillWater', kind: 'world', title: 'Still water in fog', since: '0.12.0', call: "stillWater({ light: 'gold' })",
        summary: 'Still water to the horizon in fog, with the sun or the moon behind it, which mirrors all that stands in it: take it for a calm, wide picture with few things.',
        tags: ['lake', 'sea', 'fog', 'mist', 'morning', 'sunrise', 'sunset', 'moon', 'night', 'mirror', 'reflection', 'calm', 'horizon', 'silhouette'],
        params: [
            { name: 'light', type: "'white' | 'gold' | 'grey' | 'night'", default: "'white'", about: 'The light: a morning behind fog, a low sun, an overcast day, or the moon.' },
            { name: 'fog', type: 'number or function', default: '1', range: '0 to 3', about: 'How thick the fog is. With 1, a person is grey at 30 meters.' },
            { name: 'swell', type: 'number or function', default: '0.25', range: '0 to 1', about: 'How much the water moves. 0 is a mirror.' },
            { name: 'sun', type: '[x, y, z]', about: 'The way to the sun, or to the moon. Defaults to one behind the middle.' },
            { name: 'water', type: 'string', about: 'The color that the water has where one looks down into it.' },
        ],
        example: 'examples/parts/stillWater.ts', still: 4, cost: { seconds: 0.59, by: 'gpu', on: ON }, needs: ['gpu'], related: ['studio', 'coatFigure', 'castBell'],
        notes: ['The water is at z = 0. A thing that goes under it stands in it.', 'Put something dark near the camera, or the picture has no black.', 'A sun in front of the camera makes silhouettes. Turn it with sun for things that must show their color.'],
    },
    {
        id: 'block', kind: 'thing', title: 'Blocks with words', since: '0.12.0', call: "block({ words: ['The', 'quick', 'fox'], edges: ['1', '2', '3'] })",
        summary: 'Blocks of porcelain, wood or metal with a raised or carved word on the face and a second line on the front edge: take them for tokens, cards, keys and labels.',
        tags: ['token', 'card', 'key', 'label', 'tile', 'name plate', 'letters', 'word', 'number', 'porcelain', 'ceramic', 'wood', 'steel', 'brass', 'row', 'grid'],
        params: [
            { name: 'words', type: 'string | string[] | string[][]', about: 'The words of the faces. A list of lists is rows, the first one at the back. Needed.' },
            { name: 'edges', type: 'string[]', default: '[]', about: 'The lines on the front edges, in the order of the words.' },
            { name: 'material', type: "'porcelain' | 'wood' | 'metal'", default: "'porcelain'", about: 'What it is made of.' },
            { name: 'relief', type: "'raised' | 'carved' | 'flat'", default: "'raised', and 'carved' for wood and metal", about: 'How the word is made.' },
            { name: 'at', type: 'places or (time, row) => places', about: 'Where the blocks are. A place can also have word, edge, width, relief, paint, glow, color, ink, edgeColor and edgeInk. Defaults to a row.' },
            { name: 'size', type: 'number', default: '0.07', range: '0.0001 to 100', about: 'How high a capital of the face is, in meters. All else follows.' },
            { name: 'slope', type: 'number', default: '0.5', range: '0 to 1.5', about: 'How steep the face is, in radians: 0 lies, 0.5 is a desk plate, and 1.36 stands and leans back.' },
            { name: 'face', type: 'number', default: '2.1 times the size', about: 'How long the face is, from its front to its back.' },
            { name: 'edge', type: 'number', default: '0.95 times the size', about: 'How high the front edge is.' },
            { name: 'width', type: 'number', default: 'that of its word', about: 'The width of each block.' },
            { name: 'room', type: 'number', default: '0.55 times the size', about: 'The room at each side of a word.' },
            { name: 'gap', type: 'number', default: '0.16 times the size', about: 'The gap between two blocks of a row.' },
            { name: 'rowGap', type: 'number', default: '0.8 times the size', about: 'The gap between two rows.' },
            { name: 'round', type: 'number', default: '0.1 times the size', about: 'How round its edges are.' },
            { name: 'color', type: 'string', about: 'The color of the block.' },
            { name: 'ink', type: 'string', about: 'The color of the words.' },
            { name: 'edgeColor', type: 'string', default: 'the color', about: 'The paint on the front edge.' },
            { name: 'edgeInk', type: 'string', about: 'The color of the line on the front edge.' },
            { name: 'font', type: 'FontFamily', default: "'sans'", about: 'The font of the words.' },
            { name: 'weight', type: 'number', default: '700', about: 'The weight of the font.' },
            NAME,
        ],
        example: 'examples/parts/block.ts', still: 4, cost: { seconds: 0.41, by: 'gpu', on: ON }, needs: ['gpu'], related: ['studio', 'castBell'],
        notes: ['Call it in the film, because it measures the words. block(...).row has the places of the row, and block(...).widths how wide each one is.', 'A place with scale: 0 is not there. paint from 0 to 1 paints the front edge, and relief from 1 to 0 lets a word sink.', 'A place can show another word at another time, when the word is in words.', 'With more than 32 blocks, their places are read one time for a frame, so they have no motion blur.', 'One sheet has room for 256 different words.'],
    },
    {
        id: 'castBell', kind: 'thing', title: 'Cast bells', since: '0.12.0', call: "castBell({ words: ['ANNA'], green: 0.6 })",
        summary: 'Cast bells with a raised word, moldings, a crown and a clapper, from new bronze to green with age: take them for a thing with weight and a name.',
        tags: ['bell', 'bronze', 'brass', 'verdigris', 'patina', 'church', 'tower', 'ring', 'cast', 'name', 'hot metal', 'foundry'],
        params: [
            { name: 'words', type: 'string | string[]', default: '[]', about: 'The words, one for each bell. A long word is smaller, so that all of it is seen from one side.' },
            { name: 'at', type: 'places or (time) => places', default: '[0, 0, 0]', about: 'Where the bells are, with the middle of the lip as the place. A place can also have word, swing, clapper, green and heat.' },
            { name: 'height', type: 'number', default: '1', range: '0.001 to 1000', about: 'How high a bell is, from its lip to its crown, in meters.' },
            { name: 'green', type: 'number or function', default: '0.55', range: '0 to 1', about: 'How green it is with age.' },
            { name: 'heat', type: 'number or function', default: '0', range: '0 to 1', about: 'How hot it is, as a bell that was just cast.' },
            { name: 'color', type: 'string', default: "'#b98a52'", about: 'The color of its bronze.' },
            { name: 'clapper', type: 'boolean', default: 'true', about: 'Set to false for a bell with no clapper.' },
            { name: 'font', type: 'FontFamily', default: "'serif'", about: 'The font of the words.' },
            { name: 'weight', type: 'number', default: '700', about: 'The weight of the font.' },
            NAME,
        ],
        example: 'examples/parts/castBell.ts', still: 4, cost: { seconds: 0.53, by: 'gpu', on: ON }, needs: ['gpu'], related: ['studio', 'stillWater'],
        notes: ['It looks to -y. swing turns it around its ring, at 1.22 of its height.', 'It hangs from nothing: give it a beam of your own.', 'Metal needs a world with a bright and a dark side to mirror.'],
    },
    {
        id: 'coatFigure', kind: 'person', title: 'A person in a long coat', since: '0.12.0', call: 'coatFigure({ at: [0, 0, 0] })',
        summary: 'A person in a long coat, from behind or from the side, that breathes, shifts its weight and looks around: take it for scale and for someone who sees what we see.',
        tags: ['person', 'people', 'human', 'figure', 'man', 'woman', 'coat', 'hood', 'hat', 'stranger', 'crowd', 'walker', 'silhouette', 'from behind'],
        params: [
            { name: 'at', type: 'places or (time) => places', default: '[0, 0, 0]', about: 'Where it stands, with its feet as the place. A place can also have look, weight, walk, step, reach, color and head.' },
            { name: 'height', type: 'number', default: '1.74', range: '0.01 to 100', about: 'How tall, in meters.' },
            { name: 'color', type: 'string', default: "'#20242a'", about: 'The color of the coat.' },
            { name: 'head', type: "'hood' | 'hat' | 'hair'", default: "'hood'", about: 'What it has on its head.' },
            { name: 'hair', type: 'string', default: "'#2b2019'", about: 'The color of its hair.' },
            { name: 'skin', type: 'string', default: "'#8d5f48'", about: 'The color of its skin.' },
            { name: 'alive', type: 'number', default: '1', range: '0 to 1', about: 'How much it moves by itself. 0 is a statue.' },
            { name: 'wind', type: 'number or function', default: '0.15', range: '0 to 1', about: 'How much wind moves the hem.' },
            { name: 'seed', type: 'number', default: '1', about: 'Another seed is another rhythm.' },
            NAME,
        ],
        example: 'examples/parts/coatFigure.ts', still: 4, cost: { seconds: 0.92, by: 'gpu', on: ON }, needs: ['gpu'], related: ['stillWater', 'studio'],
        notes: ['Never from in front: it has no eyes. Its hands are gloves with no fingers.', 'With no turn it looks to +y, away from most cameras.', 'Put many persons into one part, with a place for each. Three parts of it have a program that is three times as long, and it takes longer to start.', 'walk: 1 with a step that grows by 1 for each 1.37 meters is a walk.'],
    },
]
