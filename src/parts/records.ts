/**
 * What each part is, for the catalog and for `vizmatic objects`: one record beside the code, in the shape of a `CatalogRecord`. The
 * options come from the types, and the film of each record is in `catalog/examples`.
 */

export interface PartRecord {
    /** The export of `vizmatic/parts`. */
    readonly name: 'studio' | 'stillWater' | 'farWorld' | 'cards' | 'block' | 'cellPanel' | 'thingGrid' | 'signs' | 'glass' | 'splinters' | 'sums' | 'castBell' | 'coatFigure' | 'woodSkin' | 'metalSkin' | 'hotMetal' | 'stoneSkin' | 'paperSkin' | 'burnEdge' | 'flyingDrops' | 'stream' | 'swarm' | 'dustPuffs' | 'smokeWisps' | 'lightShafts' | 'lensBurst' | 'overlay'
    readonly kind: 'world' | 'thing' | 'person' | 'skin' | 'air' | 'object'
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
const OF_AIR = { ...OF_ALL, kind: 'air', guide: ['parts', 'Air'] } as const
const OF_SKINS = { ...OF_ALL, kind: 'skin', guide: ['parts', 'Skins'] } as const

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
        ...OF_ALL, name: 'farWorld', kind: 'world', title: 'A far world of pictures', call: "shader({ camera, parts: [farWorld(farWorld.landscape({ hours: day, town: true }).from(new URL('./plates/', import.meta.url)))] })",
        summary: 'What is far as pictures in layers, which were drawn one time for each hour, move against each other with the camera and go from one hour to the next. A lake between woods and hills, with a town, is a ready set: take it for a wide place that must not cost.',
        tags: 'landscape, lake, forest, trees, fir, conifer, hills, mountains, town, village, lights, reflection, background, backdrop, parallax, matte painting, plates, layers, skyline, horizon, outdoors, distance, depth, cross-fade, day to night, mist, autumn, skybox',
        notes: ['farWorld.landscape({ hours, seed, gap, town, season }) is a set: renderPlates of vizmatic/stage/export draws its plates one time in a script, and not in the film, in about 2 s each, and from(folder) is what farWorld needs. What is there stays, until its picture is another one.', 'farWorld.plate makes a picture from GLSL of your own. A picture can also be a drawing of the stage, with bright: 1.', 'eye, lens, horizon and size are those of the camera of the pictures. It looked along y, with no tilt. From there each picture is exact. From 50 degrees to the sides on, the pictures go over into the haze.', 'A layer has one picture for all hours, or one for each name of them. The names of the hours are the names of the files.', 'world: stillWater() has the pictures behind it and in its mirror. ripple is how much the water breaks them, and rim how much light the edges of things get before a dark world.', 'A layer over 1000 m is a sky: the sun is drawn in front of it.', 'farWorld_over(r, t, c) is the pictures over a light of your own.'],
        related: ['hours', 'stillWater', 'studio', 'shader'], guide: ['parts', 'A far world of pictures'],
    },
    {
        ...OF_ALL, name: 'cellPanel', kind: 'thing', title: 'A panel of numbers as cells', call: "shader({ camera, parts: [studio({ light: 'evening', sun: 0.3 }), cellPanel({ values: vector })] })",
        summary: 'A list of numbers as a panel of cells: lights behind dark glass, tiles of enamel, or print. Warm is plus, cool is minus, and brighter is larger: take it for a vector, an activation, a row of weights, from one cell to a wall of panels.',
        tags: 'vector, embedding, activation, weights, tensor, array, list of numbers, cells, pixels, led, lights, display, matrix, heatmap, tiles, mosaic, print, neurons, hidden state, features',
        notes: ['A list of lists is many panels, in one part. A place has list, lit and filled besides its turn.', 'filled from 0 to 1 lets the cells come as one reads. One that is not there yet is an empty frame, and no zero. values can be a function of the time, with max.', 'Far away a cell stands for its neighbors with the sign of the larger ones, so nothing flickers and orange and blue stay.', 'Lights show best in a dim room. Their light falls on what is before them: glow.', 'cellColor has the same colors for a flat heatmap, and its glsl() for a picture of your own.'],
        related: ['cellColor', 'thingGrid', 'heatmap', 'block', 'studio', 'shader'], guide: ['parts', 'Numbers as cells'],
    },
    {
        ...OF_ALL, name: 'thingGrid', kind: 'thing', title: 'Very many of one thing', call: "shader({ camera, parts: [studio(), thingGrid({ count: 50257, pitch: 0.05, high: (t, i, j) => 0.02 + 0.2 * snap(t, 0.01 * j), lit: shares })] })",
        summary: 'Tens of thousands of boxes, posts, domes or things of your own in rows and columns, each with its own height, light, tone and presence: take it for the true scale, a vocabulary, all users, all weights, a hall of machines, a wood.',
        tags: 'many, thousands, million, crowd, field, grid, array, instances, bars, columns, skyline, city, vocabulary, tokens, servers, seats, shafts, trees, forest, orchard, true scale, how many, bar chart 3d, terrain, wave',
        notes: ['It has up to 2048 by 2048. With count as one number, the last row is not full.', 'A value is a number, a list, or a function of the time, the column, the row and the number. A function runs for each thing in each frame: give lists for what does not move.', 'shape can be GLSL with float shape(vec3 p). It can read high, lit, tone, seed and number of its thing.', 'A block or a person in up to 1024 places of its own is at: [...] of that part.', 'Far away a thing stands for its neighbors. Over 2,000 things, shadows have hard edges, which is fast.'],
        related: ['cellPanel', 'stateGrid', 'studio', 'farWorld', 'shader'], guide: ['parts', 'Very many things'],
    },
    {
        ...OF_ALL, name: 'cards', kind: 'air', title: 'An orchard, in each season', call: "const trees = cards.trees({ kinds: ['apple', 'fir'] }) // renderPlates('plates', trees.plates) draws the sheets, one time.\nshader({ camera, parts: [farWorld({ light: day }), cards({ ...trees.from('plates'), at: cards.ring({ n: 366, radius: 24 }), season: (t) => t / 10 })] })",
        summary: 'Up to 1,024 trees as pictures that turn to the eye, in the light and the haze of the world, from snow over blossom, leaves and fruit to red leaves: take it for an orchard, a wood, an alley, a year, a day for each tree.',
        tags: 'trees, tree, orchard, forest, wood, alley, avenue, park, garden, grove, billboard, sprite, impostor, instances, many, seasons, year, spring, summer, autumn, fall, winter, snow, blossom, apples, leaves, birch, oak, fir, spruce, poplar, calendar, 365',
        notes: ['cards.trees({ kinds }) is apple, oak, birch, poplar and fir. renderPlates draws a sheet in about 3 seconds, in a script of its own. The film lights it, so one sheet is for each hour and each season.', 'season is for all of them, for one card, or { snow, leaf, bloom, fruit, hue } by hand: 0 is winter, 0.25 blossom, 0.5 summer, 0.7 fruit, 0.85 red leaves.', 'cards.ring, cards.row and cards.grove make places. Each card has its own lean, trunk and width: vary: 0 is as on the sheet.', 'lamps are the lights of a part. They light the trees and what is near.', 'Their shadows are their pictures along the sun. They have no shadows on each other, and they are not in mirrors.', '1,024 cost as much as 366: a frame with a ring around the camera is about 0.2 s.'],
        related: ['farWorld', 'hours', 'thingGrid', 'flyingDrops', 'coatFigure', 'shader'], guide: ['parts', 'Trees, and very many of them'],
    },
    {
        ...OF_ALL, name: 'signs', kind: 'thing', title: 'A calendar on a wooden board', call: "shader({ camera, parts: [studio(), signs({ words: ['MAY'], at: { at: [0, 0, 0.4], word: 'MAY' } })] })",
        summary: 'Place up to 256 labeled boxes, sheets, balls or posts in one scene. Matching signs share a letter size.',
        tags: 'signs, labels, tags, calendar, tickets, check, cross, enamel, paper, board',
        notes: ['List every word and second line in words.', 'Use a function of time for at to move signs or draw marks. Keep each sign at the same array index for motion blur.'],
        related: ['block', 'glass', 'shader'], guide: ['parts', 'Signs'],
    },
    {
        ...OF_ALL, name: 'glass', kind: 'air', title: 'Glass with light in it', call: "shader({ camera, parts: [studio({ light: 'evening' }), glass({ words: ['2.43'], at: { at: [0, 0, 0.4], size: [0.8, 0.2, 0.6], color: '#ff9a2e', lit: 1, fill: 0.7, word: '2.43' } })] })",
        summary: 'Plates, blocks and rings of colored glass, with a light that fills them, one that runs in them, and numbers as colored cells: take it for what is stored, a value that fills, a share, a layer, a thing that one looks into.',
        tags: 'glass, transparent, translucent, crystal, ice, resin, jelly, ring, plate, slab, pane, stained glass, liquid, tank, fill level, percent, progress, neon, tube, caustics, colored shadow, refraction, cache, layers',
        notes: ['lit is how much light is in it, fill how high it stands, run where a light runs, and cells colors or numbers side by side in it.', 'Its color deepens along the way through it. Near a wall or a floor, its light and its colored shadow show.', 'It shows best in a dim room with a bloom of 0.15. By day it is a filter of its color.', 'A word is white with a soft dark behind it. Give all words of the part in words.', 'Up to 64 pieces in one part. It does not bend what is behind it, and it is not in mirrors.', 'Up to 16 ways of a ray through glass are drawn, the near ones first.', 'With other air, the first one in the list of parts is in front.'],
        related: ['sums', 'studio', 'cellPanel', 'swarm', 'lightShafts', 'shader'], guide: ['parts', 'Glass'],
    },
    {
        ...OF_ALL, name: 'splinters', kind: 'air', title: 'Glass that breaks and comes back', call: "shader({ camera, parts: [studio({ light: 'evening' }), splinters({ of: { at: [0, 0, 0.5], size: [0.8, 0.1, 0.5], color: '#4fd6e0' }, at: 3.2, back: 6, floor: 0 })] })",
        summary: 'A plate, a block or a ring of glass that cracks, breaks into pieces of itself at a blow, lies on the floor, and can come back whole: take it for what is lost, a wrong value, a cache that is thrown away, a limit that breaks.',
        tags: 'shatter, break, broken, crack, smash, explode, explosion, shards, fragments, pieces, debris, destroy, lost, fail, undo, rewind, reassemble, repair, heal, kintsugi',
        notes: ['Before it breaks and after it is back, it is that piece of glass, so give it in place of glass, and not beside it.', 'The blow comes from from, and hits the nearest place. There are many small pieces at it, and long ones far from it. Small ones fly and turn faster.', 'of can be a function of the time: the pieces go on as it moved and turned at the blow, and come back to where it is then.', 'A piece has its color, its cells and its part of a word. With floor, it lies down on its wide side.', 'A moment before the blow the cracks widen to gaps. The last 0.15 s of the way back is a cross-fade.', 'dustPuffs({ kind: \'break\' }) at the same time is the dust. 130 pieces cost 0.25 to 0.30 s for a frame.', 'A picture has up to 5 of these parts, or 4 with words: each takes 3 or 4 of its 16 textures.'],
        related: ['glass', 'dustPuffs', 'swarm', 'burnEdge', 'shader'], guide: ['parts', 'Glass'],
    },
    {
        ...OF_ALL, name: 'sums', kind: 'object', title: 'Arithmetic that one sees', call: "const m = sums({ unit: 0.1 }), a = m.product(1.3, 6.6, { time: 1, is: 8.6 })\nshader({ camera, parts: [studio({ light: 'evening' }), glass({ words: m.words, at: m.pieces })] })",
        summary: 'A product as an area, a sum as lengths that join, a difference, a share of one flood, a percent that fills a glass, and a comparison, where what is drawn always has the size of its number: take it for each step of a calculation that a viewer should see.',
        tags: 'arithmetic, math, multiply, times, plus, minus, add, subtract, difference, divide, share, percent, fraction, ratio, compare, area model, bar model, dot product, weighted sum, softmax, calculation, proof without words',
        notes: ['is says what the number is, also rounded, and a false one stops the film. The written numbers have to add up too, or the step says rounded: true.', 'pieces(t) is for glass, boxes(t) and labels(t) are for a drawing of your own.', 'A thing takes part in the next step when it is whole. An earlier time stops with that time.', 'pour keeps the area while the width changes.'],
        related: ['glass', 'barChart', 'cellPanel', 'shader'], guide: ['parts', 'Arithmetic that one sees'],
    },
    {
        ...OF_ALL, name: 'block', kind: 'thing', title: 'Blocks with words', call: "shader({ camera, parts: [studio(), block({ words: ['The', 'quick', 'fox'], edges: ['1', '2', '3'] })] })",
        summary: 'Blocks of porcelain, wood or metal with a raised or carved word on the face and a second line on the front edge: take them for tokens, cards, keys and labels.',
        tags: 'token, card, key, label, tile, name plate, letters, word, number, porcelain, ceramic, wood, steel, brass, row, grid',
        notes: ['Call it in the film, because it measures the words. block(...).row has the places of the row, and block(...).widths how wide each block is.', 'A place can have word, edge, width, relief, paint, glow, color, ink, edgeColor and edgeInk. With scale: 0 it is not there. paint from 0 to 1 paints the front edge, and relief from 1 to 0 lets a word sink.', 'A place can show another word at another time, when the word is in words.', 'With more than 32 blocks, their places are read one time for a frame, so they have no motion blur.', 'One sheet has room for 256 different words.'],
        related: ['studio', 'castBell', 'woodSkin', 'stoneSkin', 'shader'],
    },
    {
        ...OF_ALL, name: 'castBell', kind: 'thing', title: 'Cast bells', call: "shader({ camera, parts: [studio(), castBell({ words: ['AURORA'], green: 0.6 })] })",
        summary: 'Cast bells with a raised word, moldings, a crown and a clapper, from new bronze to green with age: take them for a thing with weight and a name.',
        tags: 'bell, bronze, brass, verdigris, patina, church, tower, ring, cast, name, hot metal, foundry',
        notes: ['It looks to -y. A place can have word, swing, clapper, green and heat. swing turns it around its ring, at 1.22 of its height.', 'It hangs from nothing: give it a beam of your own.', 'A long word is smaller, so that all of it is seen from one side.', 'Metal needs a world with a bright and a dark side to mirror.'],
        related: ['studio', 'stillWater', 'metalSkin', 'hotMetal', 'shader'],
    },
    {
        ...OF_ALL, name: 'coatFigure', kind: 'person', title: 'A person in a long coat', call: 'shader({ camera, parts: [stillWater(), coatFigure({ at: [0, 0, 0] })] })',
        summary: 'A person in a long coat, from behind or from the side, that breathes, shifts its weight and looks around: take it for scale and for someone who sees what we see.',
        tags: 'person, people, human, figure, man, woman, coat, hood, hat, stranger, crowd, walker, silhouette, from behind',
        notes: ['Never from in front: it has no eyes. Its hands are gloves with no fingers.', 'With no turn it looks to +y, away from most cameras.', 'A place can have look, weight, walk, step, reach, color and head. Put many persons into one part, with a place for each.', 'walk: 1 with a step that grows by 1 for each 1.37 meters is a walk.'],
        related: ['stillWater', 'studio', 'figure3d', 'shader'],
    },
    {
        ...OF_SKINS, name: 'woodSkin', title: 'Wood for a 3D thing', call: "block({ words: ['OAK'], skin: woodSkin({ kind: 'oak' }) })",
        summary: 'Oak, birch, boards that are grey with age, or boards with paint that peels, cut from one trunk so that all sides of a thing fit: take it for tables, floors, signs, crates and blocks.',
        tags: 'wood, oak, birch, plank, board, timber, grain, rings, knot, nail, weathered, driftwood, barn, peeling paint, flaking paint, old paint, table, desk, floor, sign, crate, skin',
        notes: ['It is for things of shader({ parts }) and for GLSL. For a shape on the stage, take material.', 'along is the way of the grain, and the longest side of the thing is the best one.', 'plank makes boards with joints. They are across the grain, from the middle of the thing, so a plate that is thinner than a plank is one board thick.', 'age is how much paint came off for painted, and how grey weathered is.', 'Rust runs down to -z of the thing.', 'painted costs the most of all skins.'],
        related: ['stoneSkin', 'metalSkin', 'burnEdge', 'block', 'definePart', 'material'],
    },
    {
        ...OF_SKINS, name: 'metalSkin', title: 'Metal for a 3D thing', call: "castBell({ skin: metalSkin({ kind: 'iron' }) })",
        summary: 'Bronze that goes green, brass, steel with the lines of a brush, lead and cast iron, with scratches, tarnish and rust: take it for tools, weights, bells, plates and machines.',
        tags: 'metal, bronze, verdigris, patina, brass, gold, steel, brushed, stainless, aluminium, lead, type metal, iron, cast iron, rust, tarnish, scratches, lathe, turned, skin',
        notes: ['A metal is what it mirrors. It looks good in studio and under a window, and in a dark world it is dark.', "along: 'turned' is what a lathe leaves on a round thing, around z.", 'green is for bronze and brass, and age is the rust of steel and iron.', 'What is round gets dark at its sides, as from the black cards of a photographer.'],
        related: ['hotMetal', 'castBell', 'woodSkin', 'definePart', 'glsl/windowSeen'],
    },
    {
        ...OF_SKINS, name: 'hotMetal', title: 'Hot metal', call: "castBell({ skin: hotMetal({ heat: (t) => 1 - t / 10 }) })",
        summary: 'Metal that glows from red to white, with dark scale that cracks while it cools, over the skin of the cold metal: take it for a forge, a casting, or a thing that was just made.',
        tags: 'hot, glow, glowing, molten, lava, forge, foundry, casting, ember, red hot, white hot, incandescent, heat, cool down, scale, crust, skin',
        notes: ['heat can be a function: 0 is cold, 0.3 is dark red, 0.6 is orange, and 1 is white.', 'A heat that moves past 0 or 1 stays there.', 'It lights nothing by itself. Give the thing a lamp in lights, or glowOn.', 'It looks best in a dark world.', 'Do not open two films with it.'],
        related: ['metalSkin', 'burnEdge', 'castBell', 'definePart', 'glsl/sparks'],
    },
    {
        ...OF_SKINS, name: 'stoneSkin', title: 'Stone, brick, concrete and tiles', call: "block({ words: ['STONE'], skin: stoneSkin({ block: 'one' }) })",
        summary: 'A wall of cut stone, of bricks, of concrete that was cast between boards, or of glazed tiles, with joints, chips, stains and water: take it for walls, floors, pillars and plinths.',
        tags: 'stone, ashlar, masonry, wall, brick, brickwork, limewash, whitewash, concrete, board-formed, formwork, tile, glazed, ceramic, metro tile, kitchen, bathroom, castle, tower, floor, wet, skin',
        notes: ['Courses lie on the sides of a thing, and go around its corners. A round wall has a seam where its side turns: give it a place that is unrolled.', "block: 'one' is one piece, for a thing that is smaller than a block.", 'relief(p, n) is how deep the face is, for a map: the joints then throw shadows. Give the skin bump: 0.4 with it.', 'wet is water that runs down, and lime is limewash on brick.'],
        related: ['woodSkin', 'metalSkin', 'definePart', 'material/brick', 'glsl/carve'],
    },
    {
        ...OF_SKINS, name: 'paperSkin', title: 'Paper for a 3D thing', call: "definePart({ name: 'sheet', kind: 'thing', bound: 0.2, skin: paperSkin(), glsl: `float map(vec3 p) { return sdBox(p, vec3(0.15, 0.1, 0.0005)); }` })",
        summary: 'Paper of rags with fibers, specks and a tooth that the light rakes, from new to yellow: take it for sheets, cards, books, labels and boxes.',
        tags: 'paper, sheet, page, letter, card, parchment, kraft, cardboard, rag, fiber, tooth, old paper, manuscript, document, skin',
        notes: ['A sheet can curl, because the paper has no side.', "color: '#b8946a' is brown paper.", 'A thin sheet throws a better shadow with a shadowMap that is some millimeters thick.'],
        related: ['burnEdge', 'woodSkin', 'definePart', 'material/old-paper', 'letters'],
    },
    {
        ...OF_SKINS, name: 'burnEdge', title: 'Burning paper and brands', call: "definePart({ name: 'sheet', kind: 'thing', bound: 0.2, skins: { burn: burnEdge({ way: [1, 0, 0], gone: (t) => -0.15 + 0.03 * t }) }, glsl: `float map(vec3 p) { return max(sdBox(p, vec3(0.15, 0.1, 0.0005)), -burn_front(p)); } Surface skin(vec3 p, float id, inout vec3 n) { return burn(p, n); }` })",
        summary: 'The edge of a fire on another skin, brown, black and then a line that glows, as a front, as a hole that grows, or around the letters of a brand: take it for what burns away or is burnt in.',
        tags: 'burn, burning, fire, char, scorch, ember, brand, branding iron, burnt letters, hole, ash, smolder, letter that burns, destroy, dissolve, skin',
        notes: ['A front moves with gone. way is where it goes, and gone: 0 is in the middle of the thing: a sheet that is 0.3 wide burns from -0.15 to 0.15. from is the middle of a hole, and mark is the letters of a brand.', 'What is gone is cut by the map of the thing: max(sheet, -burn_front(p)).', 'ember: 0 is a burn that is out.', 'It can be on wood: burnEdge({ mark, skin: woodSkin() }).'],
        related: ['paperSkin', 'hotMetal', 'woodSkin', 'letters', 'definePart', 'glsl/sparks'],
    },
    {
        ...OF_AIR, name: 'flyingDrops', title: 'Sparks, embers, spray, crumbs, snow, motes', call: "shader({ camera, parts: [studio(), flyingDrops({ kind: 'sparks', from: [0, 0, 0.1], at: 2 })] })",
        summary: 'Small things that fly, such as sparks and spray of a blow, crumbs that fall, embers that rise, snow, and dust that hangs in the light: take them for air and matter, so that in each shot something small moves in depth.',
        tags: 'particles, sparks, embers, fire, burst, hit, blow, spray, water drops, splash, crumbs, debris, snow, snowfall, dust, motes, bokeh, depth, air, weather, emitter',
        notes: ['from is a point, points, or a function of one of them and the time that it leaves, so that they come from a hand that moves. wide is how wide the place is. For snow and motes it is the place that they fill.', 'at is when they start, and at: [2, 3.5] are two blows. until ends the kinds that go on.', 'Sizes are pixels of the stage where the camera is sharp, so they look the same in a scene of meters and in one of millimeters. reach is how far they fly: give it in a scene that is much larger or smaller than a table.', 'clock: (t) => Math.min(t, 4) lets snow stand still at 4 s.', 'With an aperture, near ones are soft discs.', 'A frame at 1920 takes about 0.007 s more on an Apple M5 Max.'],
        related: ['stream', 'swarm', 'overlay', 'hotMetal', 'studio', 'shader'],
    },
    {
        ...OF_AIR, name: 'stream', title: 'A stream of light', call: 'shader({ camera, parts: [studio(), stream({ from: [-0.6, 0, 0.15], to: [0.6, 0, 0.15], amount: 0.96, at: 2, arrive: 3 })] })',
        summary: 'Threads and drops of light that run along a way, as wide as a number and in the colors of a list of values, with a head that arrives at a time and a tail that leaves: take it for something that goes from one thing to another one.',
        tags: 'flow, light, beam, energy, data flow, value, attention, pour, river, threads, fibers, ribbon, wire, connection, edge, path, trail, rush, many to one, shares, sankey, particles',
        notes: ['from and to are points or lists of points: many to one, one to many, or pairs. path is a curve through points.', 'amount is how wide it is as a part of width. A list is one for each way, such as the shares of a whole. A function of the time changes it.', 'values are numbers: each is a band of threads, whose color says the sign and whose light says the size.', 'at is when it leaves, arrive when its head is there, and until when nothing more leaves. Give them from the words of the voice.', 'bow is how far it bends up. weave: 0 is a flat band where the bands of values stay side by side.', 'It lights what it goes by, and things hide it. In a bright room its colors are deep, and it glows less.', 'A frame at 1920 takes about 0.016 s more on an Apple M5 Max, and 0.03 s for 128 ways.'],
        related: ['flyingDrops', 'swarm', 'overlay', 'block', 'shader'],
    },
    {
        ...OF_AIR, name: 'swarm', title: 'A swarm from one shape to another one', call: "shader({ camera, parts: [studio(), swarm({ stops: [{ shape: 'key' }, { shape: 'value', arrive: 3 }] })] })",
        summary: 'Thousands of small things that go from one shape to the next one in one unbroken motion: words, drawings, points, or places that a function says. It shows that one thing is the other one: take it for a transformation.',
        tags: 'particles, morph, transformation, turn into, flock, murmuration, birds, letters, text particles, dissolve, assemble, form, scatter, points, data to chart, sand',
        notes: ['A stop is { shape, arrive, leave, to, size, turn, colors, strength }. The first one is there from its start. It leaves 1.4 s before the next one is there, or at leave.', 'A function (i, n) says the place of one of the many, so numbers can become bars, a grid or a map.', 'Letters are filled evenly, and they are read when the word is at most as long as half of the picture is wide. More than 7000 make them finer.', 'swirl: 0 is a straight way. cover: 1 and deep colors are for a bright room.', 'Call it in the film, because it measures the words.', 'A frame at 1920 takes about 0.01 s more on an Apple M5 Max.'],
        related: ['stream', 'flyingDrops', 'overlay', 'studio', 'shader'],
    },
    {
        ...OF_AIR, name: 'dustPuffs', title: 'Dust of a landing, a break or a step', call: 'shader({ camera, parts: [studio(), block({ words: [\'STONE\'] }), dustPuffs({ at: 2, wide: [0.17, 0.12, 0] })] })',
        summary: 'Dust that a blow throws up: a ring that runs out from under what lands, a cloud with splinters of what breaks, or the puff of a foot: take it for weight, when a thing lands, breaks or walks.',
        tags: 'dust, puff, cloud, landing, impact, hit, fall, drop, break, shatter, splinters, debris, step, footstep, smoke, weight, powder, sand, explosion',
        notes: ['from is a point on the floor, and wide is half of the sides of the thing: the dust comes from its edge.', 'at: [1, 2.5] are two blows at one point. As many points as times are one blow each.', 'It is thick for a moment, and half of it is gone after a third of its life, so that what landed is seen.', 'The sun of the world and the shadows of the things are on it. In a white room, give it a darker color.', 'kind: \'break\' has 50 splinters, which fly, turn and lie. splinters: 20 gives some to the other kinds.', 'Five landings at once have all of their dust. With more, each has fewer and larger balls: give a second part.', 'A frame at 1920 takes about 0.003 to 0.01 s more on an Apple M5 Max.'],
        related: ['flyingDrops', 'lensBurst', 'smokeWisps', 'overlay', 'block', 'shader'],
    },
    {
        ...OF_AIR, name: 'smokeWisps', title: 'Thin smoke that rises', call: 'shader({ camera, parts: [studio(), smokeWisps({ from: [0, 0, 0.3], height: 0.4 })] })',
        summary: 'Thin smoke that folds while it rises, from up to 8 places: take it for a candle that is out, a burnt edge, a hot thing, a cup.',
        tags: 'smoke, steam, vapor, incense, candle, wisp, fog, hot, burnt, cup, coffee, rise, haze, breath',
        notes: ['at and until are when it starts, and when no more rises. With no at, it has always been there.', 'wind is a speed, as in the other parts.', 'It shows best before something dark. In a bright room, give it a darker color, such as colors: \'#6a6f78\'.', 'It is three sheets that look to the eye, so do not fly around it fast, or through it.', 'A frame at 1920 takes about 0.004 s more for each place on an Apple M5 Max.'],
        related: ['dustPuffs', 'lightShafts', 'hotMetal', 'burnEdge', 'overlay', 'shader'],
    },
    {
        ...OF_AIR, name: 'lightShafts', title: 'Light that is seen in the air', call: "shader({ camera, parts: [studio({ light: 'evening' }), lightShafts({ kind: 'window', from: [-1.5, 0.3, 1.5] })] })",
        summary: 'Beams of light in the air through the window of the room, a window of its own, leaves, or a door that opens: take them for depth and for a moment that opens.',
        tags: 'god rays, volumetric, light beam, sun beam, sunbeam, window light, slats, haze, fog, dust in light, forest, leaves, canopy, door, opens, spotlight, projector, atmosphere',
        notes: ['With no options it is the sun as the world has it, such as through the panes of studio.', 'kind: \'door\' has opened, from 0 to 1. Give a function of the time.', 'from is the middle of the opening, and to is where its middle goes. Without from, the light comes from the sun of the world.', 'wide is half of the width and half of the height. panes is how many a window has.', 'It also lights what is around to, a little.', 'It shows best in a dim room, and seen toward the light. haze is how much there is in the air. Put motes of flyingDrops in it.', 'shadows: true has the shadows of the things in the light. With a person in it, they take up to 0.2 s of a frame.', 'size: 3 is for studio({ size: 3 }), with no window of its own.', 'A frame at 1920 takes about 0.01 to 0.02 s more on an Apple M5 Max, and up to 0.05 s where the light fills the picture: leaves take the most.'],
        related: ['flyingDrops', 'smokeWisps', 'studio', 'stillWater', 'overlay', 'shader'],
    },
    {
        ...OF_AIR, name: 'lensBurst', title: 'A flash in the lens', call: 'shader({ camera, parts: [studio(), lensBurst({ from: [0.2, 0, 0.2], at: 2 })] })',
        summary: 'What a lens does with a flash: a hot core, a glow that is as wide for a small light as for a large one, a veil and thin flares: take it for a hit, a spark, a switch, a light that answers.',
        tags: 'flash, lens flare, flare, star, glint, sparkle, glow, bloom, hit, impact, spark, explosion, light, anamorphic, veil',
        notes: ['from and at are pairs, or many times at one point, up to 12 flashes.', 'It is up at once and goes out over life. A thing before it hides it, so put it in front of the thing and not in it.', 'Its sizes are pixels of the stage, so it is as wide far away as near. size is a factor, and flare: 0 has no flares.', 'Together with sparks of flyingDrops at the same time, it is a hit.', 'A frame at 1920 takes about 0.01 s more on an Apple M5 Max while it flashes.'],
        related: ['flyingDrops', 'dustPuffs', 'stream', 'overlay', 'shader'],
    },
    {
        ...OF_AIR, kind: 'object', name: 'overlay', title: 'Air over the stage', call: 's.add(overlay(stream({ from: [-400, 0], to: [400, 80] })))',
        summary: 'Streams, sparks, snow, swarms, dust, smoke, beams and flashes over what is on the stage, with no scene: take it for a flat picture, a diagram or a tabletop.',
        tags: 'screen space, on top, 2d, flat, stage, over a diagram, over a picture, light over the page, particles over text',
        notes: ['A point [x, y] of a part is a place of the stage in pixels, and y goes down, also for floor. With no places, snow and motes fill the stage. A point [x, y, z] has its depth in y, and z goes up.', "over: 'light' is for a bright page, where light would not be seen: it is paint with the color of the light.", 'A list of parts is one picture, which is cheaper than one picture for each.', 'A frame at 1920 takes about 0.01 s.'],
        related: ['stream', 'flyingDrops', 'swarm', 'shader'],
    },
]
