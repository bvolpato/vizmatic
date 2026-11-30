/** What can be on a tabletop: plain data in stage pixels. Two views draw it. */

/** A role of the colors of a look: what is said about a thing, what is less, what a person reads, what a machine reads, a share or a probability, and what is right. Or a color, such as '#c0392b'. */
export type TableInk = 'plain' | 'quiet' | 'word' | 'number' | 'share' | 'accent' | `#${string}`
/** A place in stage pixels from the middle of the frame, with y down, or the id of a thing. */
export type TableSpot = readonly [x: number, y: number] | string

interface Common {
    /** Its name, for `to`, for a border, and for messages. Two things at one time cannot have one name. Defaults to its text, or to its kind, with a number behind it where it is not the first. */
    id?: string
    /** The middle of it, in stage pixels from the middle of the frame. y goes down. Both default to 0. */
    x?: number
    y?: number
    /** When it comes, in seconds of the film. Without it, it is there from the start of its picture. */
    on?: number
    /** When it is gone, in seconds of the film. Without it, it stays to the end of its picture. */
    off?: number
    /** How it comes: it lands, it fades in, it grows or is drawn, or it is there at once. Each kind has its own default. */
    come?: 'land' | 'fade' | 'grow' | 'cut'
    /** How much of it is there, from 0 to 1. Defaults to 1. */
    show?: number
    /** What lies over what: a thing with more is over one with less, and then the order of the list says it. Defaults to 0. */
    layer?: number
    /** How far it is over its place, in stage pixels. Defaults to 0. */
    lift?: number
    /** It stands upright, as a wall, with its lower side on the table. For plates, cards, papers, rows, tables, tiles and vectors. A label stands as letters. */
    stand?: boolean
}
/** A block with a word on its face and a number on its front edge. */
export interface TableBlock extends Common {
    kind: 'block'
    text?: string
    num?: string
    /** The size of the word. All else follows from it. Defaults to 96. */
    size?: number
    /** Defaults to the room that its word and its number need. */
    w?: number
    h?: number
    /** How high the front edge is. Defaults to 0.77 of the size. */
    edge?: number
    /** How much of the paint and of the number of its edge is there, from 0 to 1. Defaults to 1 with a number. */
    painted?: number
    /** Defaults to 'word'. */
    ink?: TableInk
    /** The color of the block. Defaults to that of the look. */
    color?: string
    /** How much it is lit as the thing that is named or counted now, from 0 to 1. */
    lit?: number
    /** How much it is one body with the block at its left or its right, from 0 to 1. `cut` writes them. */
    joinLeft?: number
    joinRight?: number
    /** How far its word is to the right of its middle, in stage pixels. */
    textAt?: number
    /** A dot before the word, such as for a piece of text that starts with a space. */
    dot?: boolean
    /** Defaults to 1. */
    scale?: number
}
/** A number, or a short word, on a plate of its own. */
export interface TablePlate extends Common { kind: 'plate'; text: string; size?: number; w?: number; h?: number; /** How much of its color is gone, from 0 to 1. */ dim?: number; scale?: number }
/** Words on the table. */
export interface TableLabel extends Common {
    kind: 'label'
    text: string
    /** What the word means, in 14 words or less. It stands under it, smaller. */
    means?: string
    /** Defaults to 56. Text of 44 and more can be read on a phone. */
    size?: number
    /** Defaults to 'plain'. */
    ink?: TableInk
    /** The side of the text that is at x. Defaults to 'center'. */
    align?: 'left' | 'center' | 'right'
    weight?: 600 | 700
    /** Start a new line at this width. */
    width?: number
    /** A thing or a place that a thin line goes to. */
    to?: TableSpot
    /** It lies on the picture, and the camera does not move it. */
    over?: boolean
    /** How much it is crossed out, from 0 to 1. */
    strike?: number
}
/** A heading of raised letters, with the number of the step. */
export interface TableHeading extends Common { kind: 'heading'; text: string; step?: number | string; /** Defaults to 76. */ size?: number; ink?: TableInk; align?: 'left' | 'center' | 'right' }
/** A sheet for what stands on it: a question, an answer, one side of a comparison. */
export interface TableCard extends Common { kind: 'card'; w: number; h: number; /** Corners. Defaults to 26. */ round?: number; dark?: boolean; color?: string; text?: string; size?: number; ink?: TableInk; align?: 'left' | 'center'; lit?: number }
/** A bracket over or under things, with its name. */
export interface TableBracket extends Common { kind: 'bracket'; /** The things that it goes over, by their ids. x, y and w follow from them. */ of?: readonly string[]; w?: number; /** It opens up, under the things. */ down?: boolean; text?: string; size?: number; ink?: TableInk; /** The room between it and the things. Defaults to 26. */ gap?: number }
/** A line from a place to a place, with a tip. `x` and `y` are not used. */
export interface TableArrow extends Common { kind: 'arrow'; from: TableSpot; to: TableSpot; /** Defaults to true. */ tip?: boolean; dash?: boolean; width?: number; ink?: TableInk; /** How much of it is drawn. Defaults to all, when it has come. */ drawn?: number }
/** A ring around a thing or a place. */
export interface TableRing extends Common { kind: 'ring'; of?: string; w?: number; h?: number; round?: number; /** The room around the thing. Defaults to 12. */ gap?: number; width?: number; ink?: TableInk }
/** A sign. A check is 'accent' and a cross is 'word' by default. */
export interface TableMark extends Common { kind: 'mark'; of: 'check' | 'cross' | 'plus' | 'equals'; size?: number; ink?: TableInk }
/** One line of a table: a key, and what belongs to it. */
export interface TableRow extends Common { kind: 'row'; row: readonly (string | null)[]; w?: number; h?: number; size?: number; /** The width of the key. Defaults to what it needs. */ keyWidth?: number; lit?: number; /** How far it is out of the table, from 0 to 1. */ out?: number }
/** Rows of a table. One of them can be found. */
export interface TableTable extends Common {
    kind: 'table'
    /** Each row has its key first, and then its cells. null is a cell that is not known yet: it is empty. */
    rows: readonly (readonly (string | null)[])[]
    /** The names of the columns. */
    head?: readonly string[]
    w?: number
    /** From a row to the next one. Defaults to 104. */
    pitch?: number
    size?: number
    keyWidth?: number
    /** The row that is looked for, as a number from 0. */
    find?: number
    /** How much it is found, from 0 to 1: it lights, and it comes out to the left. */
    found?: number
    /** How much each row is lit, from 0 to 1, in place of `found`. */
    lit?: (row: number) => number
}
export interface TableBar { name: string; value: number; /** Defaults to the value with the unit. */ text?: string; ink?: TableInk; /** How much it is lit, from 0 to 1. */ lit?: number }
/** Values as bars on one base. `y` is the base of bars that go up, and `x` that of bars that go to the right. */
export interface TableBars extends Common {
    kind: 'bars'
    values: readonly TableBar[]
    w?: number
    h?: number
    /** Defaults to 'up'. */
    way?: 'up' | 'right'
    /** The value of a bar with the full length. Defaults to the largest value. */
    max?: number
    /** What stands after each value, such as '%' or ' ms'. */
    unit?: string
    /** Defaults to what the values have, to 3. */
    digits?: number
    /** How much of its length each bar has, from 0 to 1. Defaults to all, one bar after the other, when it has come. */
    grown?: number | ((bar: number) => number)
    size?: number
    ink?: TableInk
}
/** A list of numbers as a row of small cells: warm is plus, cool is minus, and brighter is larger. */
export interface TableVector extends Common {
    kind: 'vector'
    /** null is a number that is not known yet: its cell is empty. */
    values: readonly (number | null)[]
    w?: number
    h?: number
    /** So many cells in a row. Defaults to all of them, and to 1 with `way: 'down'`. */
    cols?: number
    /** Defaults to 'right'. */
    way?: 'right' | 'down'
    /** The value with the full color. Defaults to the largest one. */
    max?: number
    /** Print the numbers with so many digits. Without it, the cells have no numbers. */
    digits?: number
    size?: number
    /** How much of each cell is there, from 0 to 1, for one that fills. */
    filled?: number | ((cell: number) => number)
}
/** A beam of light from a thing to a thing, as wide as a number. */
export interface TableBeam extends Common { kind: 'beam'; from: TableSpot; to: TableSpot; /** From 0, which is no beam, to 1, which is `width`. Defaults to 1. */ value?: number; /** The width of a beam with the value 1, in stage pixels. Defaults to 44. */ width?: number; ink?: TableInk; /** How far it bends up, in stage pixels. Defaults to a fifth of its length between things of one row, and to 0. */ bend?: number; drawn?: number }
/** A layer: a slab over the table that things go through. */
export interface TableLayer extends Common { kind: 'layer'; text?: string; w?: number; h?: number; size?: number; align?: 'left' | 'center'; /** How much it works, from 0 to 1. */ warm?: number; lit?: number }
/** A level of a tower. */
export interface TableLevel { text: string; num?: string; lit?: number; /** How much it works, from 0 to 1. */ warm?: number; color?: string }
/** Layers that stand on each other. The first one is the lowest. Its place is the middle of all of it. */
export interface TableTower extends Common { kind: 'tower'; levels: readonly (string | TableLevel)[]; w?: number; /** How high a level is on the picture. Defaults to 92. */ high?: number; /** Between two levels. Defaults to 12. */ gap?: number; /** How much of the upper side of the highest one shows. Defaults to 130. */ deep?: number; size?: number; align?: 'left' | 'center'; /** How far the levels are from each other as a factor, for a tower that opens. Defaults to 1. */ open?: number }
/** A store of glass: what is in it can be seen. */
export interface TableStore extends Common { kind: 'store'; w: number; h: number; text?: string; size?: number; /** How high it is, in stage pixels. Defaults to nearly all of `h`, so that no edge of it crosses what is in it. */ high?: number; lit?: number }
/** A counter with its unit, for a time, an amount or a size. */
export interface TableCounter extends Common { kind: 'counter'; value: number; unit?: string; digits?: number; /** The least number of digits before the point. */ places?: number; size?: number; /** What it counts, under it. */ text?: string }
/** A sheet of paper, for a document or for data. */
export interface TablePaper extends Common { kind: 'paper'; w: number; h: number; text?: string; size?: number; align?: 'left' | 'center'; /** So many gray lines, in place of text that is not read. */ lines?: number; ink?: TableInk; lit?: number }
/** The machine: a dark slab with a name, with slots, and with a tray when it is open. */
export interface TableModel extends Common { kind: 'model'; text?: string; w?: number; h?: number; size?: number; /** Where the name is, from the middle. */ textAt?: readonly [number, number]; slots?: readonly { x: number; y: number; w: number; h: number }[]; /** How deep its tray is, from 0 to 1. Things that stand on it stand in the tray. */ open?: number; /** How much it works, from 0 to 1: its line gives more light. */ warm?: number; high?: number }
/** A state of a small tile: not there, empty, or with a color of a role. */
export type TableTone = 'none' | 'off' | 'body' | 'word' | 'number' | 'share' | 'accent'
/** Many small things with states. */
export interface TableTiles extends Common { kind: 'tiles'; n: number; cols: number; /** From one to the next. Defaults to 46 and 46. */ pitch?: readonly [number, number]; /** Defaults to 0.8 of the pitch. */ size?: readonly [number, number]; tone: (tile: number) => TableTone; /** How far tile i is over its place, in stage pixels. */ drop?: (tile: number) => number }
/** An empty place that waits for a thing. */
export interface TableSocket extends Common { kind: 'socket'; w?: number; h?: number; text?: string; size?: number; ink?: TableInk; lit?: number }
/** Very many rows or plates, into the depth: a vocabulary, a corpus, all weights. `at` is the row that is at `y`, and it can run. */
export interface TableMany extends Common {
    kind: 'many'
    of?: 'row' | 'plate'
    /** What the cells say, one after the other, and then again from the start: a key and a text. */
    cells: readonly (string | readonly [key: string, text?: string])[]
    cols?: number
    w?: number
    h?: number
    pitch?: readonly [number, number]
    size?: number
    keyWidth?: number
    /** The row that is at y. It can be between two rows. */
    at?: number
    /** Rows in a second, for the blur of what runs. Defaults to 0. */
    speed?: number
    /** How many rows there are, and from which one to which one they are there. Defaults to no end. */
    rows?: number
    from?: number
    to?: number
    /** The row that is lit, and how much. */
    find?: number
    found?: number
}
/** A thing of the film, made from GLSL. `of` is its name in `solids`. */
export interface TableSolid extends Common { kind: 'solid'; of: string; /** How many stage pixels one unit of it is. Defaults to that of `solids`. */ size?: number; turn?: number }

export type TableThing = TableBlock | TablePlate | TableLabel | TableHeading | TableCard | TableBracket | TableArrow | TableRing | TableMark | TableRow | TableTable | TableBars | TableModel | TableTiles | TableSocket | TableSolid | TableVector | TableBeam | TableLayer | TableStore | TableCounter | TablePaper | TableTower | TableMany
export type TableKind = TableThing['kind']

/** The options of each kind, for a message. */
const OF_ALL = ['kind', 'id', 'x', 'y', 'on', 'off', 'come', 'show', 'layer', 'lift', 'stand'] as const
export const OPTIONS: { readonly [K in TableKind]: readonly Exclude<keyof Extract<TableThing, { kind: K }>, (typeof OF_ALL)[number]>[] } = {
    block: ['text', 'num', 'size', 'w', 'h', 'edge', 'painted', 'ink', 'color', 'lit', 'joinLeft', 'joinRight', 'textAt', 'dot', 'scale'],
    plate: ['text', 'size', 'w', 'h', 'dim', 'scale'],
    label: ['text', 'means', 'size', 'ink', 'align', 'weight', 'width', 'to', 'over', 'strike'],
    heading: ['text', 'step', 'size', 'ink', 'align'],
    card: ['w', 'h', 'round', 'dark', 'color', 'text', 'size', 'ink', 'align', 'lit'],
    bracket: ['of', 'w', 'down', 'text', 'size', 'ink', 'gap'],
    arrow: ['from', 'to', 'tip', 'dash', 'width', 'ink', 'drawn'],
    ring: ['of', 'w', 'h', 'round', 'gap', 'width', 'ink'],
    mark: ['of', 'size', 'ink'],
    row: ['row', 'w', 'h', 'size', 'keyWidth', 'lit', 'out'],
    table: ['rows', 'head', 'w', 'pitch', 'size', 'keyWidth', 'find', 'found', 'lit'],
    bars: ['values', 'w', 'h', 'way', 'max', 'unit', 'digits', 'grown', 'size', 'ink'],
    model: ['text', 'w', 'h', 'size', 'textAt', 'slots', 'open', 'warm', 'high'],
    tiles: ['n', 'cols', 'pitch', 'size', 'tone', 'drop'],
    socket: ['w', 'h', 'text', 'size', 'ink', 'lit'],
    solid: ['of', 'size', 'turn'],
    vector: ['values', 'w', 'h', 'cols', 'way', 'max', 'digits', 'size', 'filled'],
    beam: ['from', 'to', 'value', 'width', 'ink', 'bend', 'drawn'],
    layer: ['text', 'w', 'h', 'size', 'align', 'warm', 'lit'],
    store: ['w', 'h', 'text', 'size', 'high', 'lit'],
    tower: ['levels', 'w', 'high', 'gap', 'deep', 'size', 'align', 'open'],
    many: ['of', 'cells', 'cols', 'w', 'h', 'pitch', 'size', 'keyWidth', 'at', 'speed', 'rows', 'from', 'to', 'find', 'found'],
    counter: ['value', 'unit', 'digits', 'places', 'size', 'text'],
    paper: ['w', 'h', 'text', 'size', 'align', 'lines', 'ink', 'lit'],
}
export const KINDS = Object.keys(OPTIONS) as TableKind[]

const at = (time: number) => `at ${time.toFixed(2)} s`
/** A thing that cannot be drawn stops the film, with what to write. */
export function checked(thing: unknown, time: number): TableThing {
    const one = thing as TableThing & Record<string, unknown>
    if (!one || typeof one !== 'object' || Array.isArray(one)) throw new Error(`tabletop: a thing is ${JSON.stringify(thing)?.slice(0, 60) ?? String(thing)} ${at(time)}. Give a thing, such as { kind: 'label', text: 'token', x: 0, y: 200 }`)
    if (!KINDS.includes(one.kind)) throw new Error(`tabletop: the kind of a thing is ${JSON.stringify(one.kind)} ${at(time)}. The kinds are ${KINDS.join(', ')}`)
    const name = `the ${one.kind}${one.id ?? one['text'] ? ` ${JSON.stringify(one.id ?? one['text'])}` : ''}`, keys = OPTIONS[one.kind] as readonly string[]
    for (const key in one) {
        if (!keys.includes(key) && !(OF_ALL as readonly string[]).includes(key)) throw new Error(`tabletop: ${name} has no ${key}. It has ${[...keys, ...OF_ALL.slice(1)].join(', ')}`)
        const value = one[key]
        if (typeof value === 'number' && !Number.isFinite(value)) throw new Error(`tabletop: ${key} of ${name} is ${value} ${at(time)}. Give a finite number`)
        if (['x', 'y', 'on', 'off', 'show', 'layer', 'lift', 'w', 'h', 'size', 'lit', 'scale', 'open', 'found', 'painted'].includes(key) && value !== undefined && typeof value !== 'number' && !(key === 'size' && Array.isArray(value)) && !(key === 'lit' && typeof value === 'function')) throw new Error(`tabletop: ${key} of ${name} is ${JSON.stringify(value) ?? String(value)} ${at(time)}. Give a number`)
    }
    const must = (key: string, what: string) => { if (one[key] === undefined) throw new Error(`tabletop: ${name} has no ${key} ${at(time)}. Give ${what}`) }
    if (one.kind === 'label' || one.kind === 'heading' || one.kind === 'plate') { must('text', `its text, such as { kind: '${one.kind}', text: 'token' }`); if (typeof one.text !== 'string') throw new Error(`tabletop: the text of ${name} is ${JSON.stringify(one.text)} ${at(time)}. Give a text: String(value)`) }
    if (one.kind === 'card' || one.kind === 'paper' || one.kind === 'store') for (const key of ['w', 'h']) must(key, 'its size in stage pixels')
    if (one.kind === 'arrow' || one.kind === 'beam') for (const key of ['from', 'to']) must(key, 'a place [x, y], or the id of a thing')
    if (one.kind === 'row') must('row', "its key and its cells, such as ['72,600', 'strawberry']")
    if (one.kind === 'table') { must('rows', "its rows, such as [['3796', 'cow'], ['3797', 'cat']]"); if (one.rows.length === 0 || one.rows.some((row) => !Array.isArray(row) || row.some((cell) => typeof cell !== 'string' && cell !== null))) throw new Error(`tabletop: the rows of ${name} are ${JSON.stringify(one.rows)?.slice(0, 60)} ${at(time)}. Give a list of texts for each row, such as [['3796', 'cow'], ['3797', 'cat']], and null for a cell that is not known yet`) }
    if (one.kind === 'bars') { must('values', "its values, such as [{ name: 'mat', value: 62 }]"); if (one.values.length === 0 || one.values.some(({ name, value }) => typeof name !== 'string' || typeof value !== 'number' || !(value >= 0))) throw new Error(`tabletop: the values of ${name} are ${JSON.stringify(one.values)?.slice(0, 80)} ${at(time)}. Give a name and a value that is not under 0 for each bar, such as [{ name: 'mat', value: 62 }]`) }
    if (one.kind === 'tiles') { for (const key of ['n', 'cols', 'tone']) must(key, key === 'tone' ? "a function that gives the state of tile i, such as (i) => (i < 3 ? 'word' : 'off')" : 'a whole number'); if (typeof one.tone !== 'function') throw new Error(`tabletop: tone of ${name} is ${JSON.stringify(one.tone)} ${at(time)}. Give a function that gives the state of tile i`) }
    if (one.kind === 'bracket' && !one.of) must('w', 'how wide it is, or the things that it goes over: of: [ids]')
    if (one.kind === 'ring' && one.of === undefined) for (const key of ['w', 'h']) must(key, 'its size, or the thing that it goes around: of: id')
    if (one.kind === 'mark') must('of', "'check', 'cross', 'plus' or 'equals'")
    if (one.kind === 'vector') { must('values', 'its numbers, such as [0.8, -0.3, 0.1]'); if (!Array.isArray(one.values) || one.values.length === 0 || one.values.some((v) => v !== null && (typeof v !== 'number' || !Number.isFinite(v)))) throw new Error(`tabletop: the values of ${name} are ${JSON.stringify(one.values)?.slice(0, 60)} ${at(time)}. Give finite numbers, such as [0.8, -0.3, 0.1], and null for one that is not known yet`) }
    if (one.kind === 'tower') { must('levels', "its levels from below, such as ['embedding', 'layer 1', 'layer 2']"); if (!Array.isArray(one.levels) || one.levels.length === 0) throw new Error(`tabletop: the levels of ${name} are ${JSON.stringify(one.levels)} ${at(time)}. Give a text for each level, from below`) }
    if (one.kind === 'many') { must('cells', "what its cells say, such as [['3796', 'cow'], ['3797', 'cat']]"); if (!Array.isArray(one.cells) || one.cells.length === 0 || one.cells.length > 256) throw new Error(`tabletop: ${name} has ${Array.isArray(one.cells) ? one.cells.length : 'no list of'} cells ${at(time)}. Give 1 to 256. They come again from the start, for as many rows as there are`) }
    if (one.kind === 'counter') { must('value', 'the number that it shows'); if (typeof one.value !== 'number') throw new Error(`tabletop: the value of ${name} is ${JSON.stringify(one.value)} ${at(time)}. Give a number`) }
    if (one.kind === 'solid') must('of', 'the name of one of the solids')
    return one
}

/** The id that a thing has, or gets from what it says. */
export function idOf(thing: TableThing): string {
    if (thing.id !== undefined) return thing.id
    if (thing.kind === 'arrow' || thing.kind === 'beam') return `${thing.kind}:${String(thing.from)}>${String(thing.to)}`
    if (thing.kind === 'ring' || thing.kind === 'bracket') return `${thing.kind}:${String(thing.of ?? `${thing.x ?? 0},${thing.y ?? 0}`)}`
    const said = (thing as { text?: string }).text
    return said ? (thing.kind === 'block' ? said : `${thing.kind}:${said}`) : thing.kind
}
