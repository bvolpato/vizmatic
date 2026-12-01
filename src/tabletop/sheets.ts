/** The words of a table on its sheets, one sheet for each weight. A letter of the GPU comes from a sheet. */
import type { State } from './state'
import { partsOf, type Weight } from './measure'
import type { Many } from './atoms'

const OFFSET = { 700: 0, 600: 256, 800: 512 } as const
const WEIGHTS = [700, 600, 800] as const
/** A sheet has room for so many words. */
const ROOM = 256
/** The rows of a wall that a viewer can read, to each side of the one that is here, and how fast they can run for that. */
const NEAR_CELLS = 100, READ_SPEED = 8

/** Where a word is on the sheets, and which texts are put together from their parts. */
export interface WordSheets {
    index(word: string, weight: Weight): number
    /** The parts of a text that are on the sheet: all of it, its letters, or its digits and the rest. */
    parts(text: string, weight: Weight, id: string): string[]
    has(word: string, weight: Weight): boolean
}
/** For a state that is only measured: all words are on the sheet. */
export const ANY_WORDS: WordSheets = { index: () => 0, has: () => true, parts: (text) => [text] }

/** The cells of a wall that can be read, for a row that is here. */
export function nearCells({ at, cols, first, last }: Many): number[] {
    const rows = Math.max(1, Math.floor(NEAR_CELLS / cols / 2)), out: number[] = []
    for (let r = Math.max(first, Math.round(at) - rows); r <= Math.min(last, Math.round(at) + rows); r++) for (let c = 0; c < cols; c++) out.push(r * cols + c)
    return out
}

export class Sheets implements WordSheets {
    private readonly sets: Record<Weight, Map<string, number>> = { 700: new Map(), 600: new Map(), 800: new Map() }
    /** The atoms whose text is put together, so that a sheet has no word for each of its values. */
    private readonly made = new Map<string, 'digits' | 'letters'>()
    private readonly says = new Map<string, Set<string>>()
    private readonly walls = new Map<string, number>()
    private last = new Map<string, number>()
    private closed = false

    list(weight: Weight): string[] { return [...this.sets[weight].keys()] }

    /** Look at a state, so that its words are on the sheets. The states come in the order of their times, `step` apart. */
    look(state: State, step: number): void {
        const here = new Map<string, number>()
        for (const atom of state.atoms) {
            if (atom.atom === 'words') this.hears(atom.id, atom.text, atom.weight)
            else if (atom.atom === 'slab') for (const [i, print] of atom.prints.entries()) this.hears(`${atom.id}/${print.on}${i}`, print.text, print.weight)
            else if (atom.atom === 'many') {
                here.set(atom.id, atom.at)
                // What runs fast cannot be read, and it shows cells that are known.
                const before = this.last.get(atom.id), fast = before !== undefined && Math.abs(atom.at - before) / step > READ_SPEED
                if (fast) continue
                for (const i of nearCells(atom)) {
                    const { key, text } = atom.cell(i), n = this.walls.get(atom.id) ?? 0
                    if (this.sets[600].has(key) && (text === '' || this.sets[700].has(text)) || n >= NEAR_CELLS * 2) continue
                    this.put(key, 600)
                    this.put(text, 700)
                    this.walls.set(atom.id, n + 1)
                }
            }
        }
        this.last = here
    }
    private hears(id: string, text: string, weight: Weight): void {
        const key = `${weight}|${id}`, set = this.says.get(key)
        if (set) set.add(text)
        else this.says.set(key, new Set([text]))
    }

    /** All words are known. A number that runs is put together from its digits, and a text that is typed from its letters. */
    close(): void {
        for (const [key, set] of this.says) {
            const bar = key.indexOf('|'), weight = Number(key.slice(0, bar)) as Weight, id = key.slice(bar + 1), texts = [...set]
            const how = texts.length <= 4 ? undefined : texts.every((text) => /\d/.test(text)) ? 'digits' : texts.filter((text) => texts.some((other) => other !== text && other.startsWith(text))).length > texts.length * 0.6 ? 'letters' : undefined
            if (how) this.made.set(id, how)
            if (how === 'digits') for (const digit of '0123456789.,%+-−×') this.put(digit, weight)
            for (const text of texts) for (const part of partsOf(text, how)) this.put(part.trim(), weight)
            // Between two frames a text can be one that no frame has.
            if (texts.length > 1) for (const letter of new Set(texts.join(''))) this.put(letter.trim(), weight)
        }
        for (const weight of WEIGHTS) if (this.sets[weight].size > ROOM) throw new Error(`tabletop: ${this.sets[weight].size} texts of weight ${weight} come on this table, and a sheet has room for ${ROOM}. Draw it in two tables, with on and off`)
        this.says.clear()
        this.closed = true
    }
    private put(word: string, weight: Weight): void { const set = this.sets[weight]; if (word !== '' && !set.has(word)) set.set(word, set.size) }

    has(word: string, weight: Weight): boolean { return word === '' || this.sets[weight].has(word) }
    parts(text: string, weight: Weight, id: string): string[] {
        const how = this.made.get(id)
        return how || this.sets[weight].has(text) ? partsOf(text, how) : partsOf(text, 'letters')
    }
    index(word: string, weight: Weight): number {
        if (word.trim() === '') return -1
        const i = this.sets[weight].get(word)
        if (i === undefined && this.closed) throw new Error(`tabletop: the text ${JSON.stringify(word)} comes at a time that the table was not looked at. A text is a function of the time: give it a text that it has at a frame`)
        return i === undefined ? -1 : i + OFFSET[weight]
    }
}
