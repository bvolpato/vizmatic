/**
 * `vizmatic narrated batch <root>`: build each narrated film under a folder, some at a time.
 *
 * Each film goes through the steps of `vizmatic narrated build`, which run only when they have work. A film that fails
 * does not stop the others. What its steps print goes to a log in its folder, and the end is a table and a report.
 */
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync } from 'fs'
import { readFile, rename, writeFile } from 'fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { changedInput, type FilmInputs } from './film-inputs'
import { jobMemory, thisMachine, type Machine } from './film-jobs'
import { BuildError, lockFolder, makePoster, movieName, parseNarratedArgs, POSTER_SOURCE, runBuild, runCheckOnly, type NarratedParticulars, type StepRunner } from './narrated-cli'
import { changedSince, type CheckFinding } from './narrated-record'

/** What `meta.json` says of a film, for the batch and for the gallery. Every key is optional. */
export interface FilmMeta {
    title?: string
    description?: string
    category?: string
    /** Films with a lower number come first. Films with no number come after them, by their folder. */
    order?: number
    /** The moment of the movie for a poster, in seconds, for a film with no poster.png. */
    posterAt?: number
}

export interface FoundFilm {
    /** The path of the folder from the root. */
    id: string
    folder: string
    meta: FilmMeta
    /** What is wrong with its meta.json. The film fails, and the others go on. */
    problem?: string
}

const SKIPPED = new Set(['node_modules', 'dist', 'stills', 'audio', 'target'])

function readMeta(folder: string): FilmMeta {
    const path = 'meta.json'
    if (!existsSync(join(folder, path))) return {}
    let meta: unknown
    try {
        meta = JSON.parse(readFileSync(join(folder, path), 'utf8'))
    } catch (error) {
        throw new Error(`${path} is not JSON: ${(error as Error).message}`)
    }
    if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) throw new Error(`${path} must hold one object, such as { "title": "My film", "order": 1 }`)
    const found = meta as Record<string, unknown>
    for (const key of ['title', 'description', 'category']) if (found[key] !== undefined && typeof found[key] !== 'string') throw new Error(`${path}: ${key} must be a text`)
    for (const key of ['order', 'posterAt']) if (found[key] !== undefined && !Number.isFinite(found[key])) throw new Error(`${path}: ${key} must be a number`)
    return found as FilmMeta
}

/** Each folder with a film.json under the root, in the order of meta.json and then of their paths. */
export function findFilms(root: string): FoundFilm[] {
    const films: FoundFilm[] = []
    const walk = (folder: string) => {
        if (existsSync(join(folder, 'film.json'))) {
            const film: FoundFilm = { id: folder === root ? basename(root) : relative(root, folder).split(sep).join('/'), folder, meta: {} }
            try {
                film.meta = readMeta(folder)
            } catch (error) {
                film.problem = (error as Error).message
            }
            films.push(film)
            return
        }
        for (const entry of readdirSync(folder, { withFileTypes: true })) {
            if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED.has(entry.name)) walk(join(folder, entry.name))
        }
    }
    walk(root)
    return films.sort((a, b) => (a.meta.order ?? Infinity) - (b.meta.order ?? Infinity) || (a.id < b.id ? -1 : 1))
}

/** The file of a film and the name of its movie, as film.json gives them. */
export function movieOf(film: FoundFilm, draft: boolean): { entry: string; name: string } {
    let given: { entry?: string; output?: string }
    try {
        given = JSON.parse(readFileSync(join(film.folder, 'film.json'), 'utf8')) as { entry?: string; output?: string }
    } catch (error) {
        throw new Error(`film.json is not JSON: ${(error as Error).message}`)
    }
    const entry = given.entry ?? 'film.ts'
    return { entry, name: movieName({ output: given.output ?? basename(entry).replace(/\.[^.]+$/, '') }, draft) }
}

/** The films that were named, by their id or by the name of their folder. */
export function chooseFilms(films: readonly FoundFilm[], names: readonly string[]): FoundFilm[] {
    if (names.length === 0) return [...films]
    const chosen = new Set<FoundFilm>()
    for (const name of names) {
        const wanted = name.replace(/\/+$/, '')
        const found = films.filter((film) => film.id === wanted)
        const named = found.length > 0 ? found : films.filter((film) => film.id.split('/').pop() === wanted)
        if (named.length === 0) throw new Error(`--only names ${JSON.stringify(name)}, and no film has that name. The films are: ${films.map((film) => film.id).join(', ')}`)
        if (named.length > 1) throw new Error(`--only names ${JSON.stringify(name)}, and these films have that name: ${named.map((film) => film.id).join(', ')}. Give the whole path of one.`)
        chosen.add(named[0]!)
    }
    return films.filter((film) => chosen.has(film))
}

/** Films at a time for `--jobs auto`: a build uses about four cores, and the render of a movie of 1080p about 2 GB. */
export function autoFilms(machine: Machine, films: number): number {
    const memory = jobMemory({ width: 1920, height: 1080, backend: 'cpu', float: false, motionBlur: 1 }) * 1.3
    return Math.max(1, Math.min(films, 6, Math.floor(machine.cores / 4), Math.floor(Math.min(machine.memory * 0.5, machine.free * 0.7) / memory)))
}

export interface BatchArgs {
    root: string
    /** The root as the person named it. */
    shown: string
    jobs: number | 'auto'
    only: string[]
    changed: boolean
    draft: boolean
    checkOnly: boolean
    quality?: string
    allowFindings: boolean
    force: boolean
    report: string
    json: boolean
}

export function parseBatchArgs(argv: readonly string[]): BatchArgs {
    const [shown, ...rest] = argv
    if (!shown || shown.startsWith('--')) throw new Error('vizmatic narrated batch needs the folder that holds the films, such as: vizmatic narrated batch videos --draft')
    const root = resolve(shown)
    const args: BatchArgs = { root, shown, jobs: 'auto', only: [], changed: false, draft: false, checkOnly: false, allowFindings: false, force: false, report: join(root, 'narrated-batch.json'), json: false }
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!
        const value = () => {
            const given = rest[++i]
            if (given === undefined || given.startsWith('--')) throw new Error(`${arg} needs a value`)
            return given
        }
        switch (arg) {
            case '--jobs': {
                const given = value()
                if (given !== 'auto' && !/^[1-9]\d*$/.test(given)) throw new Error(`--jobs is auto, or how many films are built at a time, such as 4, but received ${given}`)
                args.jobs = given === 'auto' ? given : Number(given)
                break
            }
            case '--only':
                while (rest[i + 1] !== undefined && !rest[i + 1]!.startsWith('--')) args.only.push(...rest[++i]!.split(',').map((name) => name.trim()).filter(Boolean))
                if (args.only.length === 0) throw new Error('--only needs the films to build, such as: --only raft paxos')
                break
            case '--changed': args.changed = true; break
            case '--draft': args.draft = true; break
            case '--check-only': args.checkOnly = true; break
            case '--quality': args.quality = value(); break
            case '--allow-findings': args.allowFindings = true; break
            case '--force': args.force = true; break
            case '--report': args.report = resolve(value()); break
            case '--json': args.json = true; break
            default: throw new Error(`${arg.startsWith('--') ? 'Unknown option' : 'One word too many:'} ${arg} for vizmatic narrated batch. Its options are: --jobs, --only, --changed, --draft, --check-only, --quality, --allow-findings, --force, --report, --json`)
        }
    }
    if (args.force && args.changed) throw new Error('--changed leaves out the films that did not change, and --force builds them. Use one of the two.')
    if (args.quality === 'draft') args.draft = true
    return args
}

export type FilmResult = 'built' | 'resounded' | 'current' | 'checked' | 'failed' | 'stopped'

export interface FilmReport {
    id: string
    folder: string
    result: FilmResult
    /** The step that failed, why, and the command that runs it again. */
    step?: string
    error?: string
    again?: string
    log: string
    movie?: string
    /** Seconds of film, and bytes of the movie. */
    length?: number
    bytes?: number
    check?: { errors: number; warnings: number; findings: CheckFinding[] }
    /** Seconds that the film took, and the steps that ran. */
    seconds: number
    ran: string[]
}

export interface BatchReport {
    schemaVersion: 1
    command: 'narrated batch'
    root: string
    draft: boolean
    ok: boolean
    elapsedSeconds: number
    /** Films that did not change, which --changed left out. */
    unchanged: string[]
    films: FilmReport[]
}

const counted = (findings: readonly CheckFinding[] | undefined): FilmReport['check'] => findings && {
    errors: findings.filter((found) => found.severity === 'error').length,
    warnings: findings.filter((found) => found.severity !== 'error').length,
    findings: [...findings],
}

const clock = (seconds: number): string => {
    const whole = Math.floor(seconds)
    return whole >= 3600 ? `${Math.floor(whole / 3600)}:${String(Math.floor(whole / 60) % 60).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}` : `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
const size = (bytes: number): string => (bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} KB`)
const findingWords = (check: FilmReport['check']): string => (check ? `${check.errors} error${check.errors === 1 ? '' : 's'} and ${check.warnings} warning${check.warnings === 1 ? '' : 's'}` : '')

/** The table of a batch, one row for each film, and a line with the next command for each one that failed. */
export function batchTable(films: readonly FilmReport[]): string {
    const rows = [
        ['film', 'result', 'length', 'size', 'errors', 'warnings', 'time'],
        ...films.map((film) => [
            film.id, film.result, film.length === undefined ? '-' : clock(film.length), film.bytes === undefined ? '-' : size(film.bytes),
            film.check ? String(film.check.errors) : '-', film.check ? String(film.check.warnings) : '-', clock(film.seconds),
        ]),
    ]
    const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)))
    const line = (row: readonly string[]) => row.map((cell, column) => (column < 2 ? cell.padEnd(widths[column]!) : cell.padStart(widths[column]!))).join('  ').trimEnd()
    const failed = films.filter((film) => film.result === 'failed')
    return [
        ...rows.map(line),
        ...(failed.length > 0 ? ['', `${failed.length} of ${films.length} failed:`, ...failed.flatMap((film) => [`  ${film.id}: ${film.error}`, `    log:   ${film.log}`, `    again: ${film.again}`])] : []),
    ].join('\n')
}

/** The films at work, one at a time for the steps that take the whole machine: the voice model is one of them. */
function turns(): (label: string) => Promise<() => void> {
    let last: Promise<void> = Promise.resolve()
    return async (label) => {
        if (label !== 'voice') return () => {}
        const before = last
        let give = () => {}
        last = new Promise((done) => { give = done })
        await before
        return give
    }
}

/** The last line that a step wrote to a log. */
function lastWords(log: string): string {
    const lines = readFileSync(log, 'utf8').split(/[\r\n]+/).map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('>') && !line.startsWith('build: '))
    return (lines[lines.length - 1] ?? '').slice(0, 300)
}

/** A word that a shell reads as one word. */
const quoted = (word: string): string => (/^[\w./:@%+,=-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`)

async function posterIfNeeded(film: FoundFilm, request: ReturnType<typeof parseNarratedArgs>, particulars: NarratedParticulars, self: readonly string[], runner: StepRunner, force: boolean): Promise<boolean> {
    if (!existsSync(join(film.folder, POSTER_SOURCE))) return false
    const record = join(film.folder, 'dist', '.poster.json')
    let kept: { entry: string; inputs: FilmInputs } | undefined
    try {
        kept = JSON.parse(await readFile(record, 'utf8')) as { entry: string; inputs: FilmInputs }
    } catch {
        // No poster is on record.
    }
    if (!force && kept && existsSync(join(film.folder, 'poster.png')) && !await changedInput(join(film.folder, kept.entry), kept.inputs)) return false
    const made = await makePoster(request, particulars, self, runner)
    if (made?.inputs) await writeFile(record, JSON.stringify(made))
    return true
}

async function buildFilm(film: FoundFilm, args: BatchArgs, alone: boolean, self: readonly string[], runner: Pick<StepRunner, 'signal' | 'turn'>, onStep: (label: string) => void): Promise<FilmReport> {
    const started = performance.now()
    const shown = relative(process.cwd(), film.folder) || '.'
    const options = [
        ...(args.draft ? ['--draft'] : []), ...(args.quality ? ['--quality', args.quality] : []),
        ...(args.allowFindings ? ['--allow-findings'] : []), ...(args.force ? ['--force'] : []),
    ]
    const again = ['vizmatic', 'narrated', ...(args.checkOnly ? ['check', quoted(shown), '--motion'] : ['build', quoted(shown), ...options])].join(' ')
    const report: FilmReport = { id: film.id, folder: shown, result: 'failed', again, log: '-', seconds: 0, ran: [] }
    let log: number | undefined
    let unlock = () => {}
    const done = (result: FilmResult, more: Partial<FilmReport> = {}): FilmReport => {
        if (result !== 'failed') delete report.again
        return Object.assign(report, { result, seconds: Math.round((performance.now() - started) / 100) / 10 }, more)
    }
    try {
        // With several films at a time, each one renders in one process: the films share the cores.
        const request = parseNarratedArgs(args.checkOnly ? ['check', shown, '--motion'] : ['build', shown, ...options, ...(alone ? [] : ['--jobs', '1'])])
        if (film.problem) throw new Error(film.problem)
        const { name } = movieOf(film, args.draft)
        unlock = lockFolder(request)
        mkdirSync(join(film.folder, 'dist'), { recursive: true })
        report.log = join(shown, 'dist', `${name}.batch.log`)
        log = openSync(join(film.folder, 'dist', `${name}.batch.log`), 'w')
        const inner: StepRunner = { ...runner, log, line: (text) => { writeSync(log!, `${text}\n`) } }
        if (args.checkOnly) {
            const { film: particulars, findings } = await runCheckOnly(request, self, inner, onStep)
            return done('checked', { length: particulars.length || undefined, check: counted(findings), ran: ['check'] })
        }
        const built = await runBuild(request, self, false, inner, onStep)
        const ran = [...new Set(built.ran)]
        if (!args.draft) {
            onStep('poster')
            if (await posterIfNeeded(film, request, built.film, self, inner, args.force)) ran.push('poster')
        }
        const movie = join('dist', `${name}.mp4`)
        return done(ran.includes('render') ? 'built' : ran.includes('resound') ? 'resounded' : 'current', {
            movie: join(shown, movie), bytes: statSync(join(film.folder, movie)).size, length: built.film.length, check: counted(built.findings), ran,
        })
    } catch (error) {
        const problem = error as Error
        if (problem.name === 'AbortError' || runner.signal?.aborted) return done('stopped', { error: problem.message })
        const step = error instanceof BuildError ? error.step : undefined, findings = error instanceof BuildError ? counted(error.findings) : undefined
        const message = problem.message.split('\n')[0]!
        // What a step said last is the reason, and it is in the log.
        const said = log === undefined ? '' : lastWords(resolve(report.log))
        if (log !== undefined) writeSync(log, `${problem.message}\n`)
        return done('failed', {
            error: step === 'check' && findings ? `the check has ${findingWords(findings)}` : step === undefined ? said || message : said ? `${message}: ${said}` : message,
            ...(step === undefined ? {} : { step }), ...(findings ? { check: findings } : {}),
        })
    } finally {
        if (log !== undefined) {
            closeSync(log)
            // The gallery reads what the last batch said of a film, also when that batch had other films than the next one.
            if (report.result !== 'stopped') writeFileSync(resolve(report.log.replace(/\.log$/, '.json')), `${JSON.stringify(report, null, 1)}\n`)
        }
        unlock()
    }
}

/** Build the films, and return the report of them. */
export async function runBatch(args: BatchArgs, self: readonly string[], signal: AbortSignal, say: (line: string) => void, live?: (line: string) => void): Promise<BatchReport> {
    const started = performance.now()
    const films = chooseFilms(findFilms(args.root), args.only)
    if (films.length === 0) throw new Error(`${args.shown} holds no film: no folder in it has a film.json.`)
    const unchanged: string[] = []
    const waiting: FoundFilm[] = []
    for (const film of films) {
        if (!args.changed) {
            waiting.push(film)
            continue
        }
        let changed = true
        try {
            const { entry, name } = movieOf(film, args.draft)
            changed = film.problem !== undefined || await changedSince(film.folder, entry, name) !== undefined
        } catch {
            // The build of the film says what is wrong with its film.json.
        }
        if (changed) waiting.push(film)
        else unchanged.push(film.id)
    }
    const jobs = Math.min(Math.max(1, waiting.length), args.jobs === 'auto' ? autoFilms(thisMachine(), waiting.length) : args.jobs)
    say(`batch: ${waiting.length} film${waiting.length === 1 ? '' : 's'}${unchanged.length > 0 ? ` (${unchanged.length} did not change)` : ''}, ${jobs} at a time`)
    const reports: FilmReport[] = []
    const working = new Map<string, string>()
    const turn = turns()
    const status = () => live?.(`${reports.length} of ${waiting.length} done${reports.some((film) => film.result === 'failed') ? `, ${reports.filter((film) => film.result === 'failed').length} failed` : ''}. Now: ${[...working].map(([id, step]) => `${id} (${step})`).join(', ')}`)
    const queue = [...waiting]
    const work = async () => {
        for (let film = queue.shift(); film && !signal.aborted; film = queue.shift()) {
            const { id } = film
            working.set(id, 'starts')
            const report = await buildFilm(film, args, jobs === 1, self, { signal, turn }, (label) => { working.set(id, label); status() })
            working.delete(id)
            reports.push(report)
            const what = report.result === 'failed' ? `failed: ${report.error}` : `${report.result}${report.check ? `, ${findingWords(report.check)}` : ''}`
            say(`[${reports.length}/${waiting.length}] ${id}: ${what} (${clock(report.seconds)})`)
            status()
        }
    }
    await Promise.all(Array.from({ length: jobs }, work))
    const order = new Map(films.map((film, index) => [film.id, index]))
    reports.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
    return {
        schemaVersion: 1, command: 'narrated batch', root: args.shown, draft: args.draft, ok: reports.every((film) => film.result !== 'failed' && film.result !== 'stopped'),
        elapsedSeconds: Math.round((performance.now() - started) / 100) / 10, unchanged, films: reports,
    }
}

export async function runBatchCommand(argv: readonly string[], self: readonly string[]): Promise<void> {
    const args = parseBatchArgs(argv)
    if (!existsSync(args.root) || !statSync(args.root).isDirectory()) throw new Error(`${args.shown} is not a folder. Give the folder that holds the films.`)
    const controller = new AbortController()
    const stop = () => controller.abort()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    const tty = process.stderr.isTTY === true
    const clear = tty ? '\r\x1b[2K' : ''
    try {
        const report = await runBatch(args, self, controller.signal, (line) => process.stderr.write(`${clear}${line}\n`),
            tty ? (line) => process.stderr.write(`${clear}${line.slice(0, (process.stderr.columns ?? 100) - 1)}`) : undefined)
        if (tty) process.stderr.write(clear)
        mkdirSync(dirname(args.report), { recursive: true })
        const text = `${JSON.stringify(report, null, 2)}\n`, part = `${args.report}.${process.pid}`
        writeFileSync(part, text)
        await rename(part, args.report)
        console.log(args.json ? text.trimEnd() : batchTable(report.films))
        process.stderr.write(`batch: the report is ${relative(process.cwd(), args.report)}\n`)
        if (controller.signal.aborted) process.exitCode = 130
        else if (!report.ok) process.exitCode = 1
    } finally {
        process.removeListener('SIGINT', stop)
        process.removeListener('SIGTERM', stop)
    }
}
