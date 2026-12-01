/** `vizmatic catalog`: what a film or a figure can use. It reads one file, and it does not load the engine. */
import { existsSync, readFileSync } from 'fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { basename, dirname, extname, join, relative, resolve } from 'path'
import { fileURLToPath } from 'url'
import { CatalogSearch, strongHits, type SearchHit } from './catalog/search'
import { CATALOG_KINDS, CATALOG_SCHEMA, type Catalog, type CatalogEntry, type CatalogParam } from './catalog/types'

const ACTIONS = ['search', 'show', 'example', 'still'] as const
const SEARCH_LIMIT = 8
const LINE = 118

/** What `catalog still` and `catalog example` need from the command line of films and frames. */
export interface StillDrawer {
    film: (file: string, path: string, options: { time?: number; width: number }) => Promise<void>
    /** Draw the pictures that an example needs, in a folder beside its file. */
    plates: (file: string, folder: string) => Promise<string[]>
    frame: (file: string, outDir: string) => Promise<void>
}

/** An example with pictures of a far world exports them, and they are files beside it. */
const hasPlates = (source: string): boolean => /^export const plates\b/m.test(source)

let loaded: Catalog | undefined

function readCatalog(): Catalog {
    if (loaded) return loaded
    const here = dirname(fileURLToPath(import.meta.url))
    // Beside the bundled CLI, and beside src/ in a checkout.
    const path = [join(here, 'catalog.json'), join(here, '..', 'dist', 'catalog.json')].find((candidate) => existsSync(candidate))
    if (!path) throw new Error('The catalog of this package is missing: dist/catalog.json. In a checkout, run pnpm build.')
    const catalog = JSON.parse(readFileSync(path, 'utf8')) as Catalog
    if (catalog.schemaVersion !== CATALOG_SCHEMA) throw new Error(`The catalog ${path} has schema ${catalog.schemaVersion}, and this CLI reads schema ${CATALOG_SCHEMA}. Build or install the package again.`)
    return (loaded = catalog)
}

const search = (): CatalogSearch<CatalogEntry> => new CatalogSearch(readCatalog().entries)

function value(argv: readonly string[], index: number, name: string): string {
    const found = argv[index + 1]
    if (found === undefined || found.startsWith('--')) throw new Error(`${name} requires a value`)
    return found
}

function whole(text: string, name: string): number {
    const number = Number(text)
    if (!Number.isInteger(number) || number < 1) throw new Error(`${name} must be a whole number over 0, but received ${text}`)
    return number
}

interface Options {
    words: string[]
    json: boolean
    kind?: string
    tag?: string
    limit?: number
    out?: string
    width?: number
}

/** Each action has its own options, so a mistyped one never runs with the defaults. */
function parse(action: string, argv: readonly string[], allowed: readonly string[]): Options {
    const options: Options = { words: [], json: false }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i]!
        if (arg.startsWith('--') && !allowed.includes(arg)) throw new Error(`Unknown option ${arg} for vizmatic catalog ${action}. ${allowed.length > 0 ? `Its options are: ${allowed.join(', ')}` : 'It has none'}`)
        if (arg === '--json') options.json = true
        else if (arg === '--kind') options.kind = value(argv, i++, arg)
        else if (arg === '--tag') options.tag = value(argv, i++, arg)
        else if (arg === '--limit') options.limit = whole(value(argv, i++, arg), arg)
        else if (arg === '--out') options.out = value(argv, i++, arg)
        else if (arg === '--width') options.width = whole(value(argv, i++, arg), arg)
        else options.words.push(arg)
    }
    if (options.kind !== undefined) {
        // The plural and the title of a kind are also its name.
        const said = options.kind.toLowerCase(), kind = Object.entries(CATALOG_KINDS).find(([name, { title }]) => said === name || said === `${name}s` || said === title.toLowerCase())?.[0]
        if (!kind) throw new Error(`--kind is one of ${Object.keys(CATALOG_KINDS).join(', ')}, but received ${options.kind}`)
        options.kind = kind
    }
    return options
}

/** The entry of an id, or of an export that an entry is about. A wrong id stops with the nearest ones. */
export function entryOf(id: string | undefined, action: string): CatalogEntry {
    if (!id) throw new Error(`vizmatic catalog ${action} needs the id of an entry, such as: vizmatic catalog ${action} barChart`)
    const { entries } = readCatalog(), small = id.toLowerCase()
    const found = entries.find((entry) => entry.id === id) ?? entries.find(({ covers }) => covers.includes(id))
    if (found) return found
    // A name with no kind, or in other letters, is enough when only one entry has it.
    const near = entries.filter((entry) => entry.id.toLowerCase() === small || entry.id.toLowerCase().replace(/^[a-z0-9]+[/.]/, '') === small)
    if (near.length === 1) return near[0]!
    if (near.length > 1) throw new Error(`There are ${near.length} entries with the name ${id}: ${near.map((entry) => entry.id).join(', ')}. Give one of these ids.`)
    throw new Error(`There is no entry ${JSON.stringify(id)} in the catalog. The nearest are: ${search().nearest(id).join(', ')}.`)
}

const cut = (text: string, length: number): string => (text.length <= length ? text : `${text.slice(0, length - 3).replace(/\s+\S*$/, '')}...`)

function printKinds({ version, count, kinds, entries }: Catalog): void {
    console.log(`The catalog of vizmatic ${version}: ${count} entries.\n`)
    console.log(`${'kind'.padEnd(11)}entries  examples  what, and some of them`)
    for (const { kind, about, entries: amount, examples } of kinds) {
        const some = entries.filter((entry) => entry.kind === kind).map(({ id }) => id.replace(/^[a-z]+\//, ''))
        console.log(`${kind.padEnd(11)}${String(amount).padStart(7)}${String(examples).padStart(10)}  ${about}\n${' '.repeat(30)}${cut(some.join(' '), LINE - 30)}`)
    }
    console.log(`
Search it by meaning, then read one entry:
  vizmatic catalog search "a queue that fills up" [--kind object] [--tag network] [--limit 5] [--json]
  vizmatic catalog show requestQueue [--json]
  vizmatic catalog example requestQueue --out queue.ts
  vizmatic catalog still requestQueue --out stills`)
}

/** What one hit says in `--json`: enough to choose, and `show` has the rest. */
const brief = ({ entry, score }: SearchHit<CatalogEntry>) => ({ id: entry.id, kind: entry.kind, title: entry.title, summary: entry.summary, import: entry.import, call: entry.call, needs: entry.needs, hasExample: entry.example !== null, score: Math.round(score * 100) / 100 })

function runSearch(argv: readonly string[]): void {
    const { words, json, kind, tag, limit } = parse('search', argv, ['--kind', '--tag', '--limit', '--json'])
    const query = words.join(' ')
    if (!query.trim() && !kind && !tag) throw new Error('vizmatic catalog search needs words, such as: vizmatic catalog search "a queue that fills up"')
    const hits = search().search(query, { kind, tag, ...(query.trim() ? { limit: limit ?? SEARCH_LIMIT } : limit ? { limit } : {}) })
    // An agent pays for each line, so a weak hit is left out, unless it asks for a number of them.
    const shown = limit === undefined && query.trim() ? strongHits(hits) : hits
    if (json) {
        process.stdout.write(`${JSON.stringify({ schemaVersion: CATALOG_SCHEMA, query, hits: shown.map(brief) }, null, 2)}\n`)
        return
    }
    if (shown.length === 0) {
        console.log(`Nothing fits ${JSON.stringify(query)}${kind ? ` in the kind ${kind}` : ''}${tag ? ` with the tag ${tag}` : ''}. Try other words for it, or list a kind: vizmatic catalog search --kind ${kind ?? 'object'}`)
        return
    }
    const wide = Math.min(26, Math.max(...shown.map(({ entry }) => entry.id.length)))
    for (const { entry } of shown) console.log(`${entry.id.padEnd(wide)}  ${entry.kind.padEnd(9)}  ${cut(entry.summary, LINE)}`)
}

function printParams(title: string, params: readonly CatalogParam[]): void {
    if (params.length === 0) return
    const wide = Math.min(18, Math.max(...params.map(({ name }) => name.length + 1)))
    console.log(`\n${title}:`)
    for (const { name, type, required, default: initial, range, about } of params) {
        const facts = [initial === undefined ? '' : `default ${initial}`, range ?? ''].filter(Boolean).join(', ')
        console.log(`  ${`${name}${required ? '' : '?'}`.padEnd(wide)}  ${[type, facts ? `(${facts})` : '', about ?? ''].filter(Boolean).join('  ')}`)
    }
}

function printEntry(entry: CatalogEntry, catalog: Catalog): void {
    const { id, kind, title, summary, call, params, sets, notes, needs, cost, since, related, guide, covers, example, preview } = entry
    console.log(`${id}  (${kind}, since ${since})${title.toLowerCase().replace(/\W/g, '') === id.toLowerCase().replace(/\W/g, '') ? '' : `  ${title}`}\n${summary}\n`)
    if (entry.import) console.log(entry.import)
    console.log(call)
    const options = params.filter(({ argument }) => !argument)
    printParams('Arguments', params.filter(({ argument }) => argument))
    printParams(kind === 'component' ? 'Props' : 'Options', options)
    for (const set of sets) printParams(`${options.length > 0 ? 'And the options' : 'Options'} of ${set}`, catalog.paramSets[set] ?? [])
    if (notes.length > 0) console.log(`\nNotes:\n${notes.map((note) => `- ${note}`).join('\n')}`)
    const facts = [
        needs.length > 0 ? `Needs: ${needs.join(', ')}` : '', covers.length > 0 ? `Also here: ${covers.join(', ')}` : '', related.length > 0 ? `Related: ${related.join(', ')}` : '',
        cost && cost.seconds > 0 ? `Cost: ${cost.seconds} s for one frame of the example at 1920 by 1080 (${cost.by}, ${cost.on})` : '',
        guide ? `Guide: ${catalog.site}${guide}` : '', preview ? `Picture: ${catalog.site}${preview.file}` : '',
    ].filter(Boolean)
    if (facts.length > 0) console.log(`\n${facts.join('\n')}`)
    if (example) console.log(`\nExample, a whole file:\n\n${example.trimEnd()}`)
}

function runShow(argv: readonly string[]): void {
    const { words, json } = parse('show', argv, ['--json'])
    const entry = entryOf(words[0], 'show'), catalog = readCatalog()
    if (json) {
        // The sets that it takes come along, so that one answer has all.
        const paramSets = Object.fromEntries(entry.sets.map((set) => [set, catalog.paramSets[set] ?? []]))
        process.stdout.write(`${JSON.stringify({ schemaVersion: CATALOG_SCHEMA, entry, paramSets }, null, 2)}\n`)
    } else printEntry(entry, catalog)
}

/** What a reader does with an entry that has no example. */
function withoutExample(entry: CatalogEntry): Error {
    const instead = entry.kind === 'sound' ? ` Listen to it: vizmatic sounds render ${entry.id.slice(6)} --out ${entry.id.slice(6)}.wav`
        : entry.kind === 'music' ? ' It is music, and it has no picture. Read it: vizmatic catalog show ' + entry.id
            : entry.id === 'template/narrated' ? ' It is a folder: vizmatic new lesson --template narrated'
                : ` Its use is: ${entry.call}`
    return new Error(`${entry.id} has no example.${instead}`)
}

async function runExample(argv: readonly string[], drawer: StillDrawer): Promise<void> {
    const { words, out } = parse('example', argv, ['--out'])
    const entry = entryOf(words[0], 'example')
    if (entry.example === null) throw withoutExample(entry)
    let source = `${entry.example.trimEnd()}\n`
    if (!out) {
        process.stdout.write(source)
        return
    }
    const path = resolve(out), shown = (at: string) => relative(process.cwd(), at), taken = (at: string) => new Error(`${shown(at)} is there already. Give --out another name.`)
    // Two films in one folder each have their own pictures.
    const plates = hasPlates(source) ? `${basename(path, extname(path)).replace(/[^\w.-]+/g, '-')}-plates` : null
    if (plates) source = source.replaceAll('./plates/', `./${plates}/`)
    // After a run that could not draw them all, the next one goes on.
    const again = plates !== null && existsSync(path) && await readFile(path, 'utf8') === source
    if (existsSync(path) && !again) throw taken(path)
    if (!again) {
        if (plates && existsSync(join(dirname(path), plates))) throw taken(join(dirname(path), plates))
        await mkdir(dirname(path), { recursive: true })
        await writeFile(path, source)
        console.log(`wrote ${shown(path)}`)
    }
    if (!plates) return
    const drawn = await drawer.plates(path, plates)
    if (again && drawn.length === 0) throw taken(path)
    for (const name of drawn) console.log(`drew ${shown(join(dirname(path), name))}`)
}

async function runStill(argv: readonly string[], drawer: StillDrawer): Promise<void> {
    const { words, out = 'stills', width } = parse('still', argv, ['--out', '--width'])
    const entry = entryOf(words[0], 'still')
    if (entry.example === null) throw withoutExample(entry)
    const name = entry.id.replace(/[/.]/g, '-'), frame = entry.kind === 'component'
    if (frame && width !== undefined) throw new Error(`${entry.id} is a TSX figure, which has its own size. Leave --width out.`)
    const folder = await mkdtemp(join(tmpdir(), 'vizmatic-catalog-')), file = join(folder, `${name}.${frame ? 'tsx' : 'ts'}`)
    try {
        // A film is an ES module.
        await writeFile(join(folder, 'package.json'), '{ "type": "module" }')
        await writeFile(file, entry.example)
        if (frame) await drawer.frame(file, out)
        else {
            const path = join(resolve(out), `${name}.png`)
            if (hasPlates(entry.example)) await drawer.plates(file, 'plates')
            await drawer.film(file, path, { time: entry.preview?.time, width: width ?? 960 })
            console.log(`drew ${relative(process.cwd(), path)}`)
        }
    } finally {
        await rm(folder, { recursive: true, force: true })
    }
}

export async function runCatalogCommand(argv: readonly string[], drawer: StillDrawer): Promise<void> {
    const [action, ...rest] = argv
    if (action === undefined || action === '--json') {
        parse('', argv, ['--json'])
        const catalog = readCatalog()
        if (action === '--json') process.stdout.write(`${JSON.stringify({ schemaVersion: catalog.schemaVersion, version: catalog.version, count: catalog.count, kinds: catalog.kinds }, null, 2)}\n`)
        else printKinds(catalog)
    } else if (action === 'search') runSearch(rest)
    else if (action === 'show') runShow(rest)
    else if (action === 'example') await runExample(rest, drawer)
    else if (action === 'still') await runStill(rest, drawer)
    else throw new Error(`vizmatic catalog has ${ACTIONS.join(', ')}, and no ${JSON.stringify(action)}. To search, write: vizmatic catalog search ${JSON.stringify(argv.filter((arg) => !arg.startsWith('--')).join(' '))}`)
}
