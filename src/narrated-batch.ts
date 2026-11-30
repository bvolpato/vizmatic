/**
 * `vizmatic narrated batch <root>`: build each narrated film under a folder, some at a time.
 *
 * Each film goes through the steps of `vizmatic narrated build`. A film that fails does not stop the others. What its
 * steps print goes to a log in its folder, and the end is a table and a report.
 */
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, statSync, writeFileSync, writeSync, type Dirent } from 'fs'
import { rename } from 'fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { jobMemory, thisMachine, type Machine } from './film-jobs'
import { BuildError, buildState, filmMovie, lockFolder, makePoster, movieName, parseNarratedArgs, readFilmJson, readParticulars, runBuild, runCheckOnly, type BuildResult, type NarratedRequest, type StepRunner } from './narrated-cli'
import { lastWrite, POSTER_SOURCE, recordPoster, type CheckFinding } from './narrated-record'

/** What `meta.json` says of a film, for the batch and for the gallery. Every key is optional, and other keys are for other readers. */
export interface FilmMeta {
    title?: string
    description?: string
    category?: string
    /** Films with a lower number come first. Films with no number come after them, by their folder. */
    order?: number
    /** The second of the movie that the gallery shows, for a film with no poster.png. */
    thumbnailAt?: number
}

export interface FoundFilm {
    /** The path of the folder from the root. */
    id: string
    folder: string
    meta: FilmMeta
    /** What is wrong with its meta.json. The film fails, and the others go on. */
    problem?: string
    /** Keys of its meta.json that look like a mistake in a key. */
    warnings: string[]
}

const META_KEYS: Readonly<Record<keyof FilmMeta, 'string' | 'number'>> = { title: 'string', description: 'string', category: 'string', order: 'number', thumbnailAt: 'number' }

/** The number of single letters to change, add or take away between two words. */
function distance(a: string, b: string): number {
    let row = Array.from({ length: b.length + 1 }, (_, index) => index)
    for (let i = 1; i <= a.length; i++) {
        const next = [i]
        for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (a[i - 1]!.toLowerCase() === b[j - 1]!.toLowerCase() ? 0 : 1))
        row = next
    }
    return row[b.length]!
}

/** The key of meta.json that a person can have meant. */
const nearKey = (key: string): string | undefined => Object.keys(META_KEYS).find((known) => distance(key, known) <= 2)

function readMeta(folder: string, warnings: string[]): FilmMeta {
    const path = 'meta.json'
    if (!existsSync(join(folder, path))) return {}
    let meta: unknown
    try {
        meta = JSON.parse(readFileSync(join(folder, path), 'utf8'))
    } catch (error) {
        throw new Error(`${path} is not JSON: ${(error as Error).message}`)
    }
    if (typeof meta !== 'object' || meta === null || Array.isArray(meta)) throw new Error(`${path} must hold one object, such as { "title": "My film", "order": 1 }`)
    for (const [key, value] of Object.entries(meta)) {
        if (!Object.hasOwn(META_KEYS, key)) {
            const near = nearKey(key)
            if (near) warnings.push(`${path}: ${JSON.stringify(key)} is not a key of the batch or of the gallery. Did you mean ${JSON.stringify(near)}?`)
            continue
        }
        const kind = META_KEYS[key as keyof FilmMeta]
        if (typeof value !== kind || (kind === 'number' && !Number.isFinite(value))) throw new Error(`${path}: ${key} must be a ${kind === 'string' ? 'text' : 'number'}`)
    }
    const found = meta as FilmMeta
    if (found.thumbnailAt !== undefined && found.thumbnailAt < 0) throw new Error(`${path}: thumbnailAt is a time from the start of the movie, in seconds, so it must be 0 or more`)
    return found
}

/** Each folder with a film.json under the root, in the order of meta.json and then of their paths. */
export function findFilms(root: string): FoundFilm[] {
    const films: FoundFilm[] = []
    const walk = (folder: string) => {
        if (existsSync(join(folder, 'film.json'))) {
            const film: FoundFilm = { id: folder === root ? basename(root) : relative(root, folder).split(sep).join('/'), folder, meta: {}, warnings: [] }
            try {
                film.meta = readMeta(folder, film.warnings)
            } catch (error) {
                film.problem = (error as Error).message
            }
            films.push(film)
            return
        }
        let entries: Dirent[] = []
        try {
            entries = readdirSync(folder, { withFileTypes: true })
        } catch {
            // A folder that this person cannot read holds no film of this person.
        }
        for (const entry of entries) {
            if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') walk(join(folder, entry.name))
        }
    }
    walk(root)
    return films.sort((a, b) => (a.meta.order ?? Infinity) - (b.meta.order ?? Infinity) || (a.id < b.id ? -1 : 1))
}

/** The films that were named, by their id or by the name of their folder. A name can hold a comma, and commas also part names. */
export function chooseFilms(films: readonly FoundFilm[], words: readonly string[]): FoundFilm[] {
    if (words.length === 0) return [...films]
    const named = (name: string) => {
        const wanted = name.replace(/\/+$/, ''), found = films.filter((film) => film.id === wanted)
        return found.length > 0 ? found : films.filter((film) => film.id.split('/').pop() === wanted)
    }
    const chosen = new Set<FoundFilm>()
    for (const name of words.flatMap((word) => (named(word).length > 0 ? [word] : word.split(',').map((part) => part.trim()).filter(Boolean)))) {
        const found = named(name)
        if (found.length === 0) throw new Error(`--only names ${JSON.stringify(name)}, and no film has that name. The films are: ${films.map((film) => film.id).join(', ')}`)
        if (found.length > 1) throw new Error(`--only names ${JSON.stringify(name)}, and these films have that name: ${found.map((film) => film.id).join(', ')}. Give the whole path of one.`)
        chosen.add(found[0]!)
    }
    return films.filter((film) => chosen.has(film))
}

/** Films at a time for `--films auto`: a build uses about four cores, and the render of a movie of 1080p about 2 GB. */
export function autoFilms(machine: Machine, films: number): number {
    const memory = jobMemory({ width: 1920, height: 1080, backend: 'cpu', float: false, motionBlur: 1 }) * 1.3
    return Math.max(1, Math.min(films, 6, Math.floor(machine.cores / 4), Math.floor(Math.min(machine.memory * 0.5, machine.free * 0.7) / memory)))
}

export interface BatchArgs {
    root: string
    /** The root as the person named it. */
    shown: string
    /** Films at a time. */
    films: number | 'auto'
    /** Processes of the render of one film. */
    jobs?: string
    only: string[]
    changed: boolean
    draft: boolean
    checkOnly: boolean
    quality?: string
    allowFindings: boolean
    report: string
    json: boolean
}

export function parseBatchArgs(argv: readonly string[]): BatchArgs {
    const [shown, ...rest] = argv
    if (!shown || shown.startsWith('--')) throw new Error('vizmatic narrated batch needs the folder that holds the films, such as: vizmatic narrated batch videos --draft')
    const root = resolve(shown)
    const args: BatchArgs = { root, shown, films: 'auto', only: [], changed: false, draft: false, checkOnly: false, allowFindings: false, report: join(root, 'narrated-batch.json'), json: false }
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!
        const value = () => {
            const given = rest[++i]
            if (given === undefined || given.startsWith('--')) throw new Error(`${arg} needs a value`)
            return given
        }
        switch (arg) {
            case '--films':
            case '--jobs': {
                const given = value()
                if (given !== 'auto' && !/^[1-9]\d*$/.test(given)) throw new Error(arg === '--films' ? `--films is auto, or how many films are built at a time, such as 4, but received ${given}` : `--jobs is auto, or how many processes render one film, such as 4, but received ${given}. For films at a time: --films`)
                if (arg === '--jobs') args.jobs = given
                else args.films = given === 'auto' ? given : Number(given)
                break
            }
            case '--only':
                while (rest[i + 1] !== undefined && !rest[i + 1]!.startsWith('--')) args.only.push(rest[++i]!)
                if (args.only.length === 0) throw new Error('--only needs the films to build, such as: --only raft paxos')
                break
            case '--changed': args.changed = true; break
            case '--draft': args.draft = true; break
            case '--check-only': args.checkOnly = true; break
            case '--quality': {
                const given = value()
                if (!['draft', 'standard', 'high', 'master'].includes(given)) throw new Error(`--quality must be one of draft, standard, high, master, but received ${given}`)
                args.quality = given
                break
            }
            case '--allow-findings': args.allowFindings = true; break
            case '--report': args.report = resolve(value()); break
            case '--json': args.json = true; break
            default: throw new Error(`${arg.startsWith('--') ? 'Unknown option' : 'One word too many:'} ${arg} for vizmatic narrated batch. Its options are: --films, --only, --changed, --draft, --check-only, --quality, --jobs, --allow-findings, --report, --json`)
        }
    }
    if (args.quality === 'draft') args.draft = true
    return args
}

/** `not started`: the batch was stopped before the film. */
export type FilmResult = 'built' | 'current' | 'checked' | 'failed' | 'stopped' | 'not started'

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

/** One film at a time for the steps that take the whole machine: the voice model, and the cost, which is wrong beside another one. */
export function turns(): (label: string) => Promise<() => void> {
    const last = new Map<string, Promise<void>>([['voice', Promise.resolve()], ['cost', Promise.resolve()]])
    return async (label) => {
        const before = last.get(label)
        if (!before) return () => {}
        let give = () => {}
        last.set(label, new Promise((done) => { give = done }))
        await before
        return give
    }
}

/** The last line that the last step wrote to a log. */
function lastWords(log: string): string {
    const lines = readFileSync(log, 'utf8').split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean)
    const own = lines.slice(lines.map((line) => line.startsWith('> ')).lastIndexOf(true) + 1).filter((line) => !line.startsWith('build: '))
    return (own[own.length - 1] ?? '').slice(0, 300)
}

/** A word that a shell reads as one word. */
const quoted = (word: string): string => (/^[\w./:@%+,=-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`)

async function buildFilm(film: FoundFilm, args: BatchArgs, alone: boolean, self: readonly string[], runner: Pick<StepRunner, 'signal' | 'turn'>, onStep: (label: string) => void): Promise<FilmReport> {
    const started = performance.now()
    const shown = relative(process.cwd(), film.folder) || '.'
    const options = [
        ...(args.draft ? ['--draft'] : []), ...(args.quality ? ['--quality', args.quality] : []), ...(args.allowFindings ? ['--allow-findings'] : []),
        // With several films at a time, each one renders in one process: the films share the cores.
        ...(args.jobs ? ['--jobs', args.jobs] : alone ? [] : ['--jobs', '1']),
    ]
    const command = (step: string, more: readonly string[]) => ['vizmatic', 'narrated', step, quoted(shown), ...more].join(' ')
    const report: FilmReport = {
        id: film.id, folder: shown, result: 'failed', log: '-', seconds: 0, ran: [],
        again: args.checkOnly ? command('check', ['--motion']) : command('build', [...(args.draft ? ['--draft'] : []), ...(args.quality ? ['--quality', args.quality] : []), ...(args.allowFindings ? ['--allow-findings'] : []), ...(args.jobs ? ['--jobs', args.jobs] : [])]),
    }
    const done = (result: FilmResult, more: Partial<FilmReport> = {}): FilmReport => {
        if (result !== 'failed') delete report.again
        return Object.assign(report, { result, seconds: Math.round((performance.now() - started) / 100) / 10 }, more)
    }
    let log: number | undefined
    let unlock = () => {}
    /** The step that works, for an error that names none. */
    let step: string | undefined
    const at = (label: string) => { step = label; onStep(label) }
    try {
        if (film.problem) throw new Error(film.problem)
        const { output } = readFilmJson(film.folder), name = movieName({ output }, args.draft)
        // A check builds nothing, so its log and its report are not the ones of the last build.
        const logName = args.checkOnly ? `${movieName({ output }, false)}.check` : `${name}.batch`
        const request = parseNarratedArgs(args.checkOnly ? ['check', shown, '--motion'] : ['build', shown, ...options])
        unlock = lockFolder(request)
        mkdirSync(join(film.folder, 'dist'), { recursive: true })
        report.log = join(shown, 'dist', `${logName}.log`)
        log = openSync(join(film.folder, 'dist', `${logName}.log`), 'w')
        const inner: StepRunner = { ...runner, log, line: (text) => { writeSync(log!, `${text}\n`) } }
        if (args.checkOnly) {
            const { film: particulars, findings } = await runCheckOnly(request, self, inner, at)
            return done('checked', { length: particulars.length || undefined, check: counted(findings), ran: ['check'] })
        }
        const movie = { movie: join(shown, 'dist', `${name}.mp4`), bytes: 0 }
        // A draft has no poster, and a film with no scenes/poster.ts has one of its own or none.
        const drawn = !args.draft && existsSync(join(film.folder, POSTER_SOURCE))
        const state = args.changed ? await buildState(request) : undefined
        if (state) inner.line(`build: ${state.current ? 'current' : 'made again'}: ${state.why}`)
        let built: BuildResult | undefined
        if (state?.current) {
            Object.assign(report, { length: state.record!.length, check: counted(state.record!.findings) })
        } else {
            built = await runBuild(request, self, false, inner, at)
            Object.assign(report, { length: built.film.length, check: counted(built.findings), ran: [...new Set(built.ran)] })
        }
        movie.bytes = statSync(join(film.folder, 'dist', `${name}.mp4`)).size
        Object.assign(report, movie)
        const draws = drawn && !(state?.current && state.poster)
        const written = draws ? await lastWrite(filmMovie(request), 'film') : 0
        let poster = false
        try {
            if (draws) {
                at('poster')
                // The movie is there, so what runs again is the poster alone.
                report.again = command('poster', [])
                const posterRequest: NarratedRequest = { ...request, command: 'poster', options: new Map() }
                await makePoster(posterRequest, built?.film ?? await readParticulars(posterRequest, inner), self, inner)
                report.ran.push('poster')
                poster = true
            }
        } finally {
            if (built) await built.keep(poster)
            else if (poster) await recordPoster(filmMovie(request), written)
        }
        return done(report.ran.length > 0 ? 'built' : 'current')
    } catch (error) {
        const problem = error as Error
        if (problem.name === 'AbortError' || runner.signal?.aborted) return done('stopped', { error: problem.message })
        const failed = error instanceof BuildError ? error.step : step, findings = error instanceof BuildError ? counted(error.findings) : undefined
        const message = problem.message.split('\n')[0]!
        // What a program said last is the reason, and it is in the log. A message of this command line says the reason itself.
        const program = /^the step "|did not start: the lines above/.test(message)
        let said = ''
        try {
            if (log !== undefined) {
                if (program) said = lastWords(resolve(report.log))
                writeSync(log, `${problem.message}\n`)
            }
        } catch {
            // A step can remove the folder of the log.
        }
        return done('failed', {
            error: failed === 'check' && findings ? `the check has ${findingWords(findings)}` : said ? (message.startsWith('the step "') ? `${message}: ${said}` : said) : message,
            ...(failed === undefined ? {} : { step: failed }), ...(findings ? { check: findings } : {}),
        })
    } finally {
        unlock()
        try {
            if (log !== undefined) closeSync(log)
            // The gallery reads what the last batch said of a film, also when that batch had other films than the next one.
            if (log !== undefined && report.result !== 'stopped') {
                const path = resolve(report.log.replace(/\.log$/, '.json'))
                mkdirSync(dirname(path), { recursive: true })
                writeFileSync(path, `${JSON.stringify(report, null, 1)}\n`)
            }
        } catch {
            // The report of the batch has the same.
        }
    }
}

/** Build the films, and return the report of them. */
export async function runBatch(args: BatchArgs, self: readonly string[], signal: AbortSignal, say: (line: string) => void, live?: (line: string) => void): Promise<BatchReport> {
    const started = performance.now()
    const films = chooseFilms(findFilms(args.root), args.only)
    if (films.length === 0) throw new Error(`${args.shown} holds no film: no folder in it has a film.json.`)
    const together = Math.min(films.length, args.films === 'auto' ? autoFilms(thisMachine(), films.length) : args.films)
    say(`batch: ${films.length} film${films.length === 1 ? '' : 's'}, ${together} at a time`)
    for (const film of films) for (const warning of film.warnings) say(`batch: ${film.id}: ${warning}`)
    const reports = new Map<FoundFilm, FilmReport>()
    const working = new Map<string, string>()
    const turn = turns()
    const failures = () => [...reports.values()].filter((film) => film.result === 'failed').length
    const status = () => live?.(`${reports.size} of ${films.length} done${failures() > 0 ? `, ${failures()} failed` : ''}. Now: ${[...working].map(([id, step]) => `${id} (${step})`).join(', ')}`)
    const bare = (film: FoundFilm, result: FilmResult, error?: string): FilmReport => ({ id: film.id, folder: relative(process.cwd(), film.folder) || '.', result, log: '-', seconds: 0, ran: [], ...(error === undefined ? {} : { error }) })
    const queue = [...films]
    let ended = 0
    const work = async () => {
        for (let film = queue.shift(); film; film = queue.shift()) {
            if (signal.aborted) {
                reports.set(film, bare(film, 'not started'))
                continue
            }
            const { id } = film
            working.set(id, 'starts')
            let report: FilmReport
            try {
                report = await buildFilm(film, args, together === 1, self, { signal, turn }, (label) => { working.set(id, label); status() })
            } catch (error) {
                // Nothing that one film does stops the batch.
                report = bare(film, 'failed', (error as Error).message)
            }
            working.delete(id)
            reports.set(film, report)
            const what = report.result === 'failed' ? `failed: ${report.error}` : `${report.result}${report.check ? `, ${findingWords(report.check)}` : ''}`
            say(`[${++ended}/${films.length}] ${id}: ${what} (${clock(report.seconds)})`)
            status()
        }
    }
    await Promise.all(Array.from({ length: together }, work))
    const made = films.map((film) => reports.get(film)!)
    return {
        schemaVersion: 1, command: 'narrated batch', root: args.shown, draft: args.draft, ok: made.every((film) => !['failed', 'stopped', 'not started'].includes(film.result)),
        elapsedSeconds: Math.round((performance.now() - started) / 100) / 10, films: made,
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
        const text = `${JSON.stringify(report, null, 2)}\n`
        console.log(args.json ? text.trimEnd() : batchTable(report.films))
        if (controller.signal.aborted) process.exitCode = 130
        else if (!report.ok) process.exitCode = 1
        mkdirSync(dirname(args.report), { recursive: true })
        const part = `${args.report}.${process.pid}`
        writeFileSync(part, text)
        await rename(part, args.report)
        process.stderr.write(`batch: the report is ${relative(process.cwd(), args.report)}\n`)
    } finally {
        process.removeListener('SIGINT', stop)
        process.removeListener('SIGTERM', stop)
    }
}
