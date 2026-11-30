/** Where the GLSL of an author has steps: the calls of the library that go along a ray, and the loops of the author. */
import { functionAt, functionsOf } from './gpu-glsl'

/** A place with steps, and how to write it with half of them. */
export interface GlslSteps {
    /** How a message calls it. */
    readonly say: string
    readonly steps: number
    readonly half: number
    /** The text with half of the steps. All calls of one function with the same steps are one place. */
    readonly halved: string
}

/** The functions of the library with steps: which argument they are, how many without it, and the arguments that a call needs before them. */
const CALLS: Readonly<Record<string, { at: number; none: number; fill: readonly (string | null)[] }>> = {
    march: { at: 2, none: 160, fill: [null, '100.0'] },
    marchLand: { at: 2, none: 300, fill: [null, null] },
    throughAir: { at: 2, none: 0, fill: [null, null, null] },
    shadow: { at: 4, none: 44, fill: [null, null, '30.0', '0.02'] },
}
/** The functions that the library calls. */
const ENTRIES = new Set(['light', 'paint', 'mainImage', 'map', 'land', 'air', 'airLight', 'shadowMap'])
/** A loop of fewer turns than this is not what makes a picture slow. */
const TURNS = 12

/** The arguments of a call: where each starts and ends, for an open bracket at a place. */
function argumentsAt(text: string, open: number): { list: { from: number; to: number }[]; end: number } | null {
    const list: { from: number; to: number }[] = []
    let depth = 0, from = open + 1
    for (let i = open; i < text.length; i++) {
        const c = text[i]!
        if (c === '(' || c === '[') depth++
        else if (c === ')' || c === ']') {
            depth--
            if (depth > 0) continue
            if (text.slice(from, i).trim() !== '') list.push({ from, to: i })
            return { list, end: i }
        } else if (c === ',' && depth === 1) {
            list.push({ from, to: i })
            from = i + 1
        }
    }
    return null
}

interface Edit { from: number; to: number; text: string }

/** The places with steps, the ones with most steps first. A number that the GLSL computes is not known, and not here. */
export function glslSteps(glsl: string): GlslSteps[] {
    // Comments keep their length, so a place in the text is a place in the GLSL.
    const text = glsl.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (found) => found.replace(/[^\n]/g, ' ')), own = functionsOf(glsl)
    const places = new Map<string, { say: string; steps: number; half: number; edits: Edit[] }>()
    const add = (say: string, steps: number, half: number, edit: Edit) => {
        const key = `${say} ${steps}`, place = places.get(key) ?? { say, steps, half, edits: [] }
        place.edits.push(edit)
        places.set(key, place)
    }
    for (const [name, { at, none, fill }] of Object.entries(CALLS)) {
        // A function of the author takes the place of the one of the library.
        if (own.has(name)) continue
        for (const found of text.matchAll(new RegExp(`(?<![\\w.])${name}\\s*\\(`, 'g'))) {
            const call = argumentsAt(text, found.index + found[0].length - 1)
            if (!call) continue
            const given = call.list[at], written = given && text.slice(given.from, given.to).trim()
            if (written !== undefined && !/^\d+$/.test(written)) continue
            const steps = written === undefined ? none : Number(written), half = Math.max(4, Math.round(steps / 2))
            if (steps <= half) continue
            const missing = fill.slice(call.list.length)
            if (given === undefined && missing.some((one) => one === null)) continue
            add(`${name} has ${steps} steps${written === undefined ? ', which it has when none are given' : ''}`, steps, half, given ? { from: given.from, to: given.to, text: ` ${half}` } : { from: call.end, to: call.end, text: [...missing.map((one) => `, ${one}`), `, ${half}`].join('') })
        }
    }
    const reached = (name: string) => ENTRIES.has(name) || [...text.matchAll(new RegExp(`\\b${name}\\b`, 'g'))].length > 1
    for (const found of text.matchAll(/\bfor\s*\(\s*int\s+(\w+)\s*=\s*\d+\s*;\s*\1\s*<=?\s*(\d+)\s*;/g)) {
        const turns = Number(found[2]), half = Math.round(turns / 2), inside = functionAt(glsl, found.index)
        // Nothing calls a function whose name is there one time.
        if (turns < TURNS || inside !== null && !reached(inside)) continue
        const to = found.index + found[0].lastIndexOf(found[2]!) + found[2]!.length
        add(`the loop of ${inside ?? 'the GLSL'} has ${turns} turns`, turns, half, { from: to - found[2]!.length, to, text: String(half) })
    }
    return [...places.values()].sort((a, b) => b.steps - a.steps).map(({ say, steps, half, edits }) => ({
        say, steps, half, halved: edits.sort((a, b) => b.from - a.from).reduce((made, { from, to, text: put }) => made.slice(0, from) + put + made.slice(to), glsl),
    }))
}
