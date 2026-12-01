/** What can be on a tabletop: plain data in stage pixels. Two views draw it. */
import { parseColor } from '../stage'

/** A role of color: what is said about a thing, what is less, what a person reads, what a machine reads, a share or a probability, and what is right. Or a color, such as '#c0392b' or 'teal'. */
export type TableInk = 'plain' | 'quiet' | 'word' | 'number' | 'share' | 'accent' | (string & {})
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
    /** The color of the block. Defaults to that of the materials. */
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
export interface TableTower extends Common { kind: 'tower'; levels: readonly (string | TableLevel)[]; w?: number; /** How high a level is on the picture. Defaults to 92. */ high?: number; /** Between two levels. Defaults to 12. */ gap?: number; /** How much of the upper side of the highest one shows. Defaults to 130. */ deep?: number; size?: number; align?: 'left' | 'center'; /** How far the levels are from each other, as a factor of `gap`, for a tower that opens. Defaults to 1. */ spread?: number }
/** A store of glass: what is in it can be seen. */
export interface TableStore extends Common { kind: 'store'; w: number; h: number; text?: string; size?: number; /** How high it is, in stage pixels. Defaults to nearly all of `h`, so that no edge of it crosses what is in it. */ high?: number; lit?: number }
/** A counter with its unit, for a time, an amount or a size. */
export interface TableCounter extends Common { kind: 'counter'; value: number; unit?: string; digits?: number; /** The least number of digits before the point. */ places?: number; size?: number; /** What it counts, under it. */ text?: string }
/** A sheet of paper, for a document or for data. */
export interface TablePaper extends Common { kind: 'paper'; w: number; h: number; text?: string; size?: number; align?: 'left' | 'center'; /** So many gray lines, in place of text that is not read. */ lines?: number; ink?: TableInk; lit?: number }
/** The machine: a dark slab with a name, with slots, and with a tray when it is open. */
export interface TableModel extends Common { kind: 'model'; text?: string; w?: number; h?: number; size?: number; /** Where the name is, from the middle. */ textAt?: readonly [number,
    number]; slots?: readonly { x: number; y: number; w: number; h: number }[]; /** How deep its tray is, from 0 to 1. Things that stand on it stand in the tray. */ open?: number; /** How much it works, from 0 to 1: its line gives more light. */ warm?: number; high?: number }
/** A state of a small tile: not there, empty, or with a color of a role. */
export type TableTone = 'none' | 'off' | 'body' | 'word' | 'number' | 'share' | 'accent'
/** Many small things with states. */
export interface TableTiles extends Common { kind: 'tiles'; n: number; cols: number; /** From one to the next. Defaults to 46 and 46. */ pitch?: readonly [number,
    number]; /** Defaults to 0.8 of the pitch. */ size?: readonly [number,
    number]; tone: (tile: number) => TableTone; /** How far tile i is over its place, in stage pixels. */ drop?: (tile: number) => number }
/** An empty place that waits for a thing. */
export interface TableSocket extends Common { kind: 'socket'; w?: number; h?: number; text?: string; size?: number; ink?: TableInk; lit?: number }
/** Very many rows or plates, into the depth: a vocabulary, a corpus, all weights. `at` is the row that is at `y`, and it can run. */
export interface TableMany extends Common {
    kind: 'many'
    of?: 'row' | 'plate'
    /** What cell i says: a key, or a key and a text. With `cols`, the cells go from left to right, row after row. While the rows run fast, and far away, where nobody can read, cells come again. */
    cell: (cell: number) => string | readonly [key: string, text?: string]
    cols?: number
    w?: number
    h?: number
    pitch?: readonly [number, number]
    size?: number
    /** The width of the key. Defaults to what the first, the last and the found one need. */
    keyWidth?: number
    /** The row that is at y. It can be between two rows. */
    at?: number
    /** How many rows there are. Defaults to no end. */
    rows?: number
    /** The first and the last row that is there. Defaults to all. */
    first?: number
    last?: number
    /** The row that is lit, and how much. */
    find?: number
    found?: number
}
/** A thing of the film, made from GLSL. `of` is its name in `solids`. */
export interface TableSolid extends Common { kind: 'solid'; of: string; /** How many stage pixels one unit of it is. Defaults to that of `solids`. */ unit?: number; turn?: number }

export type TableThing = TableBlock | TablePlate | TableLabel | TableHeading | TableCard | TableBracket | TableArrow | TableRing | TableMark | TableRow | TableTable | TableBars | TableModel | TableTiles | TableSocket | TableSolid | TableVector | TableBeam | TableLayer | TableStore | TableCounter | TablePaper | TableTower | TableMany
export type TableKind = TableThing['kind']

// ── Checks ──────────────────────────────────────────────────────────────────

type Rule = keyof typeof RULES | readonly string[]
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const pair = (v: unknown): boolean => Array.isArray(v) && v.length === 2 && v.every(finite)
const isColor = (v: unknown): boolean => { if (typeof v !== 'string') return false; try { parseColor(v); return true } catch { return false } }
const INKS = ['plain', 'quiet', 'word', 'number', 'share', 'accent']
/** What an option can be, and what a message says to give. */
const RULES = {
    number: [finite, 'a number'],
    over0: [(v: unknown) => finite(v) && v > 0, 'a number over 0'],
    whole: [(v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e9, 'a whole number that is not under 0'],
    count: [(v: unknown) => Number.isInteger(v) && (v as number) > 0 && (v as number) < 1e9, 'a whole number over 0'],
    digits: [(v: unknown) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 12, 'a whole number from 0 to 12'],
    // A move with weight goes a little over its end.
    part: [(v: unknown) => finite(v) && v > -0.3 && v < 1.3, 'a number from 0 to 1'],
    partOf: [(v: unknown) => typeof v === 'function' || finite(v) && v > -0.3 && v < 1.3, 'a number from 0 to 1, or a function that gives one'],
    call: [(v: unknown) => typeof v === 'function', 'a function'],
    text: [(v: unknown) => typeof v === 'string', 'a text: String(value)'],
    step: [(v: unknown) => typeof v === 'string' || finite(v), 'a number or a text'],
    yes: [(v: unknown) => typeof v === 'boolean', 'true or false'],
    ink: [(v: unknown) => INKS.includes(v as string) || isColor(v), "'plain', 'quiet', 'word', 'number', 'share' or 'accent', or a color, such as '#c0392b'"],
    color: [isColor, "a color, such as '#c0392b'"],
    spot: [(v: unknown) => typeof v === 'string' && v !== '' || pair(v), 'the id of a thing, or a place [x, y]'],
    two: [pair, 'two numbers, such as [46, 46]'],
    texts: [(v: unknown) => Array.isArray(v) && v.length > 0 && v.every((one) => typeof one === 'string'), "a list of texts, such as ['id', 'word']"],
    ids: [(v: unknown) => Array.isArray(v) && v.length > 0 && v.every((one) => typeof one === 'string' && one !== ''), "a list of ids, such as ['cat', 'sat']"],
    cells: [(v: unknown) => Array.isArray(v) && v.length > 0 && v.every((one) => typeof one === 'string' || one === null),
        "its key and its cells, such as ['3797', 'cat'], and null for a cell that is not known yet"],
    rows: [(v: unknown) => Array.isArray(v) && v.length > 0 && v.every((row) => Array.isArray(row) && row.length > 0 && row.every((one) => typeof one === 'string' || one === null)),
        "a list of texts for each row, such as [['3796', 'cow'], ['3797', 'cat']], and null for a cell that is not known yet"],
    numbers: [(v: unknown) => Array.isArray(v) && v.length > 0 && v.every((one) => one === null || finite(one)), 'finite numbers, such as [0.8, -0.3, 0.1], and null for one that is not known yet'],
    bars: [(v: unknown) => Array.isArray(v) && v.length > 0 && v.every((bar) => isOnly(bar,
        ['name', 'value', 'text', 'ink', 'lit']) && typeof bar['name'] === 'string' && finite(bar['value']) && bar['value'] >= 0),
        "a name and a value that is not under 0 for each bar, and text, ink and lit where it has them, such as [{ name: 'mat', value: 62 }]"],
    levels: [(v: unknown) => Array.isArray(v) && v.length > 0 && v.every((level) => typeof level === 'string' || isOnly(level,
        ['text', 'num', 'lit', 'warm', 'color']) && typeof level['text'] === 'string'),
        "a text for each level, from below, or { text, num, lit, warm, color }"],
    slots: [(v: unknown) => Array.isArray(v) && v.every((slot) => isOnly(slot, ['x', 'y', 'w', 'h']) && ['x', 'y', 'w', 'h'].every((key) => finite(slot[key]))), 'a list of { x, y, w, h }'],
} as const satisfies Record<string, readonly [(value: unknown) => boolean, string]>
const isOnly = (value: unknown, keys: readonly string[]): value is Record<string, unknown> => typeof value === 'object' && value !== null && Object.keys(value).every((key) => keys.includes(key))

const OF_ALL = { id: 'text', x: 'number', y: 'number', on: 'number', off: 'number', come: ['land', 'fade', 'grow', 'cut'], show: 'part', layer: 'number',
    lift: 'number', stand: 'yes' } as const satisfies { readonly [O in keyof Common]-?: Rule }
const SIDES = ['left', 'center', 'right'], TWO_SIDES = ['left', 'center']
/** The options of each kind, with what they can be. */
export const OPTIONS: { readonly [K in TableKind]: { readonly [O in Exclude<keyof Extract<TableThing, { kind: K }>, keyof Common | 'kind'>]-?: Rule } } = {
    block: { text: 'text', num: 'text', size: 'over0', w: 'over0', h: 'over0', edge: 'over0', painted: 'part', ink: 'ink', color: 'color', lit: 'part',
        joinLeft: 'part', joinRight: 'part', textAt: 'number', dot: 'yes', scale: 'over0' },
    plate: { text: 'text', size: 'over0', w: 'over0', h: 'over0', dim: 'part', scale: 'over0' },
    label: { text: 'text', means: 'text', size: 'over0', ink: 'ink', align: SIDES, weight: 'number', width: 'over0', to: 'spot', over: 'yes', strike: 'part' },
    heading: { text: 'text', step: 'step', size: 'over0', ink: 'ink', align: SIDES },
    card: { w: 'over0', h: 'over0', round: 'number', dark: 'yes', color: 'color', text: 'text', size: 'over0', ink: 'ink', align: TWO_SIDES, lit: 'part' },
    bracket: { of: 'ids', w: 'over0', down: 'yes', text: 'text', size: 'over0', ink: 'ink', gap: 'number' },
    arrow: { from: 'spot', to: 'spot', tip: 'yes', dash: 'yes', width: 'over0', ink: 'ink', drawn: 'part' },
    ring: { of: 'text', w: 'over0', h: 'over0', round: 'number', gap: 'number', width: 'over0', ink: 'ink' },
    mark: { of: ['check', 'cross', 'plus', 'equals'], size: 'over0', ink: 'ink' },
    row: { row: 'cells', w: 'over0', h: 'over0', size: 'over0', keyWidth: 'over0', lit: 'part', out: 'part' },
    table: { rows: 'rows', head: 'texts', w: 'over0', pitch: 'over0', size: 'over0', keyWidth: 'over0', find: 'whole', found: 'part', lit: 'call' },
    bars: { values: 'bars', w: 'over0', h: 'over0', way: ['up', 'right'], max: 'over0', unit: 'text', digits: 'digits', grown: 'partOf', size: 'over0', ink: 'ink' },
    model: { text: 'text', w: 'over0', h: 'over0', size: 'over0', textAt: 'two', slots: 'slots', open: 'part', warm: 'part', high: 'over0' },
    tiles: { n: 'whole', cols: 'count', pitch: 'two', size: 'two', tone: 'call', drop: 'call' },
    socket: { w: 'over0', h: 'over0', text: 'text', size: 'over0', ink: 'ink', lit: 'part' },
    solid: { of: 'text', unit: 'over0', turn: 'number' },
    vector: { values: 'numbers', w: 'over0', h: 'over0', cols: 'count', way: ['right', 'down'], max: 'over0', digits: 'digits', size: 'over0', filled: 'partOf' },
    beam: { from: 'spot', to: 'spot', value: 'part', width: 'over0', ink: 'ink', bend: 'number', drawn: 'part' },
    layer: { text: 'text', w: 'over0', h: 'over0', size: 'over0', align: TWO_SIDES, warm: 'part', lit: 'part' },
    store: { w: 'over0', h: 'over0', text: 'text', size: 'over0', high: 'over0', lit: 'part' },
    tower: { levels: 'levels', w: 'over0', high: 'over0', gap: 'number', deep: 'over0', size: 'over0', align: TWO_SIDES, spread: 'number' },
    many: { of: ['row', 'plate'], cell: 'call', cols: 'count', w: 'over0', h: 'over0', pitch: 'two', size: 'over0', keyWidth: 'over0', at: 'number', rows: 'count',
        first: 'whole', last: 'whole', find: 'whole', found: 'part' },
    counter: { value: 'number', unit: 'text', digits: 'digits', places: 'digits', size: 'over0', text: 'text' },
    paper: { w: 'over0', h: 'over0', text: 'text', size: 'over0', align: TWO_SIDES, lines: 'whole', ink: 'ink', lit: 'part' },
}
/** What each kind must have. */
const MUST: Partial<Record<TableKind, readonly string[]>> = {
    label: ['text'], heading: ['text'], plate: ['text'], card: ['w', 'h'], paper: ['w', 'h'], store: ['w', 'h'], arrow: ['from', 'to'], beam: ['from', 'to'],
        row: ['row'], table: ['rows'], bars: ['values'],
    tiles: ['n', 'cols', 'tone'], mark: ['of'], vector: ['values'], tower: ['levels'], many: ['cell'], counter: ['value'], solid: ['of'],
}
export const KINDS = Object.keys(OPTIONS) as TableKind[]
/** The kinds that can stand upright. A label stands as letters. */
export const STANDS: readonly TableKind[] = ['plate', 'card', 'paper', 'row', 'table', 'tiles', 'vector', 'socket']

export const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : typeof value === 'number' ? String(value) : JSON.stringify(value)?.slice(0, 60) ?? String(value))
export const listed = (list: readonly string[]): string => list.map((one) => `'${one}'`).join(', ').replace(/, ([^,]*)$/, ' or $1')
const wants = (rule: Rule): string => (typeof rule === 'string' ? RULES[rule][1] : listed(rule))
const right = (rule: Rule, value: unknown): boolean => (typeof rule === 'string' ? RULES[rule][0](value) : rule.includes(value as string))

/** A thing that cannot be drawn stops the film, with what to write. */
export function checked(thing: unknown, time: number): TableThing {
    const at = `at ${time.toFixed(2)} s`, one = thing as TableThing & Record<string, unknown>
    if (!one || typeof one !== 'object' || Array.isArray(one)) throw new Error(`tabletop: a thing is ${said(thing)} ${at}. Give a thing, such as { kind: 'label', text: 'token', x: 0, y: 200 }`)
    if (!KINDS.includes(one.kind)) throw new Error(`tabletop: the kind of a thing is ${said(one.kind)} ${at}. The kinds are ${KINDS.join(', ')}`)
    const name = `the ${one.kind}${one.id ?? one['text'] ? ` ${said(one.id ?? one['text'])}` : ''}`, own = OPTIONS[one.kind] as Readonly<Record<string, Rule>>,
        all = OF_ALL as Readonly<Record<string, Rule>>
    for (const key in one) {
        const value = one[key], rule = own[key] ?? all[key]
        if (key === 'kind' || value === undefined) continue
        if (!rule) throw new Error(`tabletop: ${name} has no ${key}. It has ${[...Object.keys(own), ...Object.keys(all)].join(', ')}`)
        if (!right(rule, value)) throw new Error(`tabletop: ${key} of ${name} is ${said(value)} ${at}. Give ${wants(rule)}`)
    }
    if (one.id === '') throw new Error(`tabletop: the id of ${name} is an empty text ${at}. Give a name, such as 'cat', or leave it out`)
    for (const key of MUST[one.kind] ?? []) if (one[key] === undefined) throw new Error(`tabletop: ${name} has no ${key} ${at}. Give ${wants(own[key]!)}`)
    if (one.kind === 'bracket' && !one.of && one.w === undefined) throw new Error(`tabletop: ${name} has no w ${at}. Give how wide it is, or the things that it goes over: of: ['cat', 'sat']`)
    if (one.kind === 'ring' && one.of === undefined && (one.w === undefined || one.h === undefined)) throw new Error(`tabletop: ${name} has no size ${at}. Give w and h, or the thing that it goes around: of: 'cat'`)
    if (one.kind === 'bars' && one.max !== undefined) { const over = one.values.find(({ value }) => value > one.max!); if (over) throw new Error(`tabletop: the value of the bar ${said(over.name)} is ${over.value} ${at}, and max is ${one.max}. Give a max that is not under it`) }
    if (one.kind === 'table' && one.head && one.head.length > Math.max(...one.rows.map(({ length }) => length))) throw new Error(`tabletop: head of ${name} has ${one.head.length} names ${at}, and its rows have ${Math.max(...one.rows.map(({ length }) => length))} cells. Give one name for each column`)
    if (one.kind === 'counter' && Math.abs(one.value) >= 1e15) throw new Error(`tabletop: value of ${name} is ${one.value} ${at}. Give a number with 15 digits or fewer, and a unit, such as value: 12, unit: 'trillion'`)
    if (one.kind === 'label' && one.weight !== undefined && one.weight !== 600 && one.weight !== 700) throw new Error(`tabletop: weight of ${name} is ${said(one.weight)} ${at}. Give 600 or 700`)
    if (one.on !== undefined && one.off !== undefined && one.off <= one.on) throw new Error(`tabletop: ${name} is gone at ${one.off} s, and it comes at ${one.on} s. Give an off that is later than its on`)
    if (one.stand && one.kind !== 'label' && !STANDS.includes(one.kind)) throw new Error(`tabletop: a ${one.kind} cannot stand. ${STANDS.join(', ')} and label can. Write a tower for layers, or a solid for a thing of your own`)
    return one
}

/** The id that a thing has, or gets from what it says. */
export function idOf(thing: TableThing): string {
    if (thing.id !== undefined) return thing.id
    if (thing.kind === 'arrow' || thing.kind === 'beam') return `${thing.kind}:${String(thing.from)}>${String(thing.to)}`
    if (thing.kind === 'ring' || thing.kind === 'bracket') return `${thing.kind}:${String(thing.of ?? `${thing.x ?? 0},${thing.y ?? 0}`)}`
    const text = (thing as { text?: string }).text
    return text ? (thing.kind === 'block' ? text : `${thing.kind}:${text}`) : thing.kind
}
