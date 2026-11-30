/**
 * The search of the catalog. The CLI and the page of the site have the same one. It ranks with BM25 over the name, the
 * tags, the summary, the notes and the parameters, with other words for a word, and it forgives a wrong letter. The same
 * words give the same order on each machine.
 */
import type { CatalogEntry } from './types'

/** What the search reads of an entry. */
export type Searchable = Pick<CatalogEntry, 'id' | 'kind' | 'title' | 'summary' | 'tags' | 'notes' | 'covers' | 'params'> & { group?: string }

export interface SearchOptions {
    kind?: string
    tag?: string
    limit?: number
}

export interface SearchHit<T extends Searchable = Searchable> {
    entry: T
    score: number
}

/** Words that say nothing about a thing. */
const STOP = new Set('a an and are as at be by can do for from get how i if in into is it its me my need of on one or our show shows showing so one slowly some that the their them then there this to up use want we what when where which who will with you your make makes making like something thing look looks'.split(' '))

/** Words that mean nearly the same. Each group is written as a person would say it. */
const SAME: readonly string[] = [
    'person people human man woman character someone somebody actor figure pedestrian', 'walk walking stroll step', 'run jog', 'sit seat chair', 'hand finger', 'talk speak say conversation chat',
    'night dark midnight evening', 'sky heaven', 'star starry', 'sea ocean water lake wave', 'river stream', 'fire flame burn burning ember campfire', 'explosion explode blast boom blow bomb', 'storm rain weather thunder',
    'snow winter flake', 'fog mist haze smoke cloud', 'sun sunrise sunset dawn dusk', 'moon lunar', 'mountain hill terrain landscape', 'desert sand dune beach', 'tree forest nature plant',
    'queue line wait waiting backlog buffer', 'fill full overflow', 'request call message', 'worker thread process actor', 'server machine host node rack', 'computer laptop pc desktop', 'phone smartphone mobile', 'datacenter cluster cloud',
    'text word sentence', 'title heading headline', 'letter glyph character', 'type typing typewriter keyboard', 'write writing handwriting pen', 'caption subtitle', 'quote citation cite saying', 'font typeface',
    'sound audio noise sfx', 'music score soundtrack song melody', 'bell chime ring', 'hit impact slam crash', 'whoosh swoosh swish',
    'chart graph plot diagram', 'bar column', 'pie donut share proportion', 'line series trend', 'heatmap heat matrix', 'table spreadsheet grid', 'distribution histogram', 'interval uncertainty confidence error', 'compare comparison versus',
    'timeline history date chronology roadmap', 'sequence protocol handshake swimlane', 'flow pipeline stage', 'tree hierarchy branch', 'network graph edge', 'list row item', 'grid cell',
    'appear reveal enter entrance show intro', 'disappear hide leave exit remove', 'move travel slide translate', 'zoom camera pan closeup', 'turn rotate spin', 'grow scale enlarge', 'fade dissolve opacity', 'change transform become morph transition',
    'shake vibrate wobble tremble', 'follow track trace trail', 'highlight emphasis emphasize attention point', 'blur focus defocus bokeh', 'glow light halo shine lamp', 'shadow shade', 'reflection mirror', 'bounce spring elastic', 'random noise seed jitter',
    'crowd many thousand swarm', 'picture image photo screenshot', 'icon pictogram symbol logo', 'arrow pointer', 'circle ring disc', 'ball sphere globe planet', 'box cube crate', 'curve spline path', 'grid plane',
    'equation formula math latex tex', 'number digit count counter', 'vector direction', 'derivative slope tangent', 'integral area', 'probability chance random dice', 'neural network model', 'attention transformer', 'token word', 'code program source snippet', 'terminal console shell',
    'wood plank timber', 'stone rock slate', 'metal steel iron', 'paper page sheet', 'cloth fabric', 'wall brick facade', 'glass transparent',
    'money coin payment', 'package parcel box', 'door entrance', 'security lock key', 'idea bulb', 'search magnifier inspect', 'factory conveyor machine', 'robot android', 'book read reading library', 'document paper file',
    'success correct win done pass', 'failure error wrong fail', 'alarm alert warning', 'clock time deadline', 'background backdrop', 'presentation slide deck', 'kpi metric statistic', 'boundary border', 'camera lens',
]

const FIELDS = { id: 6, title: 5, tags: 4, kind: 2, summary: 2.6, covers: 2, notes: 0.8, params: 0.5 } as const
type Field = keyof typeof FIELDS
const FIELD_NAMES = Object.keys(FIELDS) as Field[]
/** Of two entries that fit the same, a film takes the one that needs no shader and no figure. */
const LATER: Readonly<Record<string, number>> = { glsl: 0.92, component: 0.92, helper: 0.95 }
const K1 = 1.3, B = 0.55
/** How much a word counts that is not the word of the search: another word for it, a wrong letter, a beginning. */
const OTHER_WORD = 0.42, WRONG_LETTER = 0.5, BEGINNING = 0.6

/** The hits that fit nearly as well as the best one. The rest has one of the words and not its meaning. */
export function strongHits<T extends Searchable>(hits: readonly SearchHit<T>[], share = 0.4): SearchHit<T>[] {
    return hits.filter(({ score }) => score >= share * (hits[0]?.score ?? 0))
}

/** The words of a text, in small letters. `barChart` and `bar-chart` are two words, and `prop3d` is prop and 3d. */
export function wordsOf(text: string): string[] {
    return (text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Za-z])(\dd)\b/gi, '$1 $2').toLowerCase().match(/[a-z0-9]+/g) ?? [])
}

/** A word without its ending, so that walks, walking and walked are one. */
export function stem(word: string): string {
    if (word.length < 4 || /\d/.test(word)) return word
    let w = word
    if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`
    else if (/(?:s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2)
    else if (w.endsWith('s') && !/(?:ss|us|is)$/.test(w)) w = w.slice(0, -1)
    if (w.endsWith('ing') && w.length > 5) w = w.slice(0, -3)
    else if (w.endsWith('ed') && w.length > 4 && !w.endsWith('eed')) w = w.slice(0, -2)
    if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1)
    if (w.length > 3 && /([^aeioulsz])\1$/.test(w)) w = w.slice(0, -1)
    return w
}

const plain = (text: string): string => wordsOf(text).join(' ')
const terms = (text: string): string[] => wordsOf(text).map(stem)

function otherWords(): Map<string, Set<string>> {
    const map = new Map<string, Set<string>>()
    for (const group of SAME) {
        const stems = terms(group)
        for (const word of stems) map.set(word, new Set([...map.get(word) ?? [], ...stems.filter((other) => other !== word)]))
    }
    return map
}

/** How many letters differ, up to a limit. Two letters in the wrong order are one. */
export function distance(a: string, b: string, limit: number): number {
    if (Math.abs(a.length - b.length) > limit) return limit + 1
    let before: number[] = [], last = Array.from({ length: b.length + 1 }, (_, j) => j)
    for (let i = 1; i <= a.length; i++) {
        const row = [i]
        let least = i
        for (let j = 1; j <= b.length; j++) {
            let cost = Math.min(last[j]! + 1, row[j - 1]! + 1, last[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cost = Math.min(cost, before[j - 2]! + 1)
            row.push(cost)
            least = Math.min(least, cost)
        }
        if (least > limit) return limit + 1
        before = last
        last = row
    }
    return last[b.length]!
}

interface Document<T> {
    entry: T
    order: number
    /** How often each word is in each field. */
    counts: Map<string, Partial<Record<Field, number>>>
    lengths: Record<Field, number>
    /** The id, the title and the tags in plain words, for a search of exactly that. */
    names: Set<string>
}


export class CatalogSearch<T extends Searchable> {
    private readonly documents: Document<T>[]
    private readonly holders = new Map<string, number[]>()
    private readonly mean: Record<Field, number>
    private readonly other = otherWords()

    constructor(private readonly entries: readonly T[]) {
        this.documents = entries.map((entry, order) => {
            const texts: Record<Field, string> = {
                id: `${entry.id.replace(/^[a-z]+\//, '')} ${plain(entry.id.replace(/^[a-z]+\//, '')).replace(/ /g, '')}`, title: entry.title, tags: entry.tags.join(' '), kind: `${entry.kind} ${entry.id.includes('/') ? entry.id.split('/')[0] : ''}`, summary: entry.summary,
                covers: entry.covers.join(' '), notes: entry.notes.join(' '), params: entry.params.map(({ name, type }) => `${name} ${type.startsWith("'") ? type : ''}`).join(' '),
            }
            const counts: Document<T>['counts'] = new Map(), lengths = {} as Record<Field, number>
            for (const field of FIELD_NAMES) {
                const list = terms(texts[field]).filter((term) => !STOP.has(term))
                lengths[field] = list.length
                for (const term of list) {
                    const count = counts.get(term) ?? {}
                    count[field] = (count[field] ?? 0) + 1
                    counts.set(term, count)
                }
            }
            for (const term of counts.keys()) this.holders.set(term, [...this.holders.get(term) ?? [], order])
            return { entry, order, counts, lengths, names: new Set([entry.id, entry.id.replace(/^[a-z0-9]+[/.]/i, ''), entry.title, ...entry.tags, ...entry.covers].map(plain)) }
        })
        this.mean = Object.fromEntries(FIELD_NAMES.map((field) => [field, this.documents.reduce((sum, { lengths }) => sum + lengths[field], 0) / Math.max(1, entries.length) || 1])) as Record<Field, number>
    }

    /** The entries that fit the words, the best one first. No words are all entries, in the order of the catalog. */
    search(query: string, options: SearchOptions = {}): SearchHit<T>[] {
        const allowed = (entry: T) => (!options.kind || entry.kind === options.kind) && (!options.tag || entry.tags.includes(options.tag.toLowerCase()))
        const asked = wordsOf(query), said = [...new Set(asked.map(stem))].filter((term) => !STOP.has(term))
        const hits: SearchHit<T>[] = []
        if (said.length === 0 && asked.length === 0) {
            for (const { entry } of this.documents) if (allowed(entry)) hits.push({ entry, score: 0 })
            return hits.slice(0, options.limit ?? hits.length)
        }
        // A search of small words only, such as "up", is a search of them.
        const wanted = (said.length > 0 ? said : asked.map(stem)).map((term) => this.alternatives(term))
        const whole = plain(query)
        for (const document of this.documents) {
            if (!allowed(document.entry)) continue
            let score = 0, found = 0
            for (const alternatives of wanted) {
                let best = 0
                for (const [term, weight] of alternatives) best = Math.max(best, weight * this.score(document, term))
                if (best > 0) found++
                score += best
            }
            if (document.names.has(whole)) score = score * 1.3 + 6
            score *= LATER[document.entry.kind] ?? 1
            if (score === 0) continue
            // An entry that has all the words comes before one that has one of them often.
            hits.push({ entry: document.entry, score: score * (0.35 + 0.65 * found / wanted.length) })
        }
        const order = new Map(this.documents.map(({ entry, order }) => [entry, order]))
        hits.sort((a, b) => b.score - a.score || order.get(a.entry)! - order.get(b.entry)!)
        return hits.slice(0, options.limit ?? hits.length)
    }

    /** The ids that look the most like a wrong one. */
    nearest(id: string, count = 3): string[] {
        const wrong = id.toLowerCase(), bare = wrong.replace(/^[a-z0-9]+[/.]/, '')
        const near = this.documents.map(({ entry, order }) => {
            const right = entry.id.toLowerCase(), name = right.replace(/^[a-z0-9]+[/.]/, '')
            const limit = Math.max(2, Math.ceil(wrong.length / 2))
            const far = Math.min(distance(wrong, right, limit), distance(bare, name, limit) + (bare === wrong ? 0.25 : 0.5), ...entry.covers.map((name) => distance(wrong, name.toLowerCase(), limit) + 0.5))
            return { id: entry.id, order, far: right.startsWith(wrong) || name.startsWith(bare) ? Math.min(far, 1.5) : far, limit }
        }).filter(({ far, limit }) => far <= limit).sort((a, b) => a.far - b.far || a.order - b.order).map(({ id }) => id)
        return [...new Set([...near, ...this.search(id, { limit: count }).map(({ entry }) => entry.id)])].slice(0, count)
    }

    private score({ counts, lengths }: Document<T>, term: string): number {
        const count = counts.get(term)
        if (!count) return 0
        let often = 0
        for (const field of FIELD_NAMES) if (count[field]) often += FIELDS[field] * count[field] / (1 - B + B * lengths[field] / this.mean[field])
        const holders = this.holders.get(term)!.length
        return Math.log(1 + (this.entries.length - holders + 0.5) / (holders + 0.5)) * often / (K1 + often)
    }

    /** The words to look for in the place of one, and how much each counts. */
    private alternatives(term: string): [string, number][] {
        const list = new Map<string, number>([[term, 1]]), put = (word: string, weight: number) => { if (!list.has(word)) list.set(word, weight) }
        for (const word of this.other.get(term) ?? []) put(word, OTHER_WORD)
        if (term.length >= 3) for (const word of this.holders.keys()) if (word !== term && word.startsWith(term)) put(word, BEGINNING * term.length / word.length)
        // A wrong letter is looked for only where the word is in no entry.
        if (!this.holders.has(term) && term.length >= 4) {
            const limit = term.length >= 8 ? 2 : 1
            for (const word of this.holders.keys()) {
                const far = distance(term, word, limit)
                if (far > limit) continue
                put(word, WRONG_LETTER / far)
                for (const other of this.other.get(word) ?? []) put(other, OTHER_WORD * WRONG_LETTER / far)
            }
        }
        return [...list]
    }
}
