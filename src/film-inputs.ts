/**
 * What the picture of a film is made from: the code of the film, the files that it reads, and the library.
 *
 * A build that leaves a movie as it is must know that nothing changed. A list that misses something gives a wrong movie,
 * so the list has two sources. The bundle of the film names each module. A watch on the process names each file and
 * folder that the film reads or looks for, each variable of the environment that it reads, and what nobody can compare,
 * such as a program that it runs or the clock. A film with something that nobody can compare has changed, always.
 */
import childProcess from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEsbuild } from './stage/gpu-source'

/** Plain data, so that a file can keep it. Each path counts from the folder of the film file. */
export interface FilmInputs {
    /** The hash of the library: the engine that the film imports, this command line, and the sound tools. */
    library: string
    /** The hash of each file. A folder that the film only looked for is 'folder'. */
    files: Record<string, string>
    /** The hash of the names in each folder that the film listed. */
    folders: Record<string, string>
    /** What the film looked for and did not find. */
    absent: string[]
    /** The variables of the environment that the code of the film read. */
    env: string[]
    /** What nobody can compare, in words. */
    unknown: string[]
}

/** What a watch saw. */
export interface FilmReads {
    /** Each path that was looked at, and if something was there at that time. */
    looked: Map<string, boolean>
    listed: Set<string>
    env: Set<string>
    unknown: Set<string>
}

export const noReads = (): FilmReads => ({ looked: new Map(), listed: new Set(), env: new Set(), unknown: new Set() })

/** Reads as plain data, for another process. */
export interface SentReads {
    looked: [string, boolean][]
    listed: string[]
    env: string[]
    unknown: string[]
}

export const sentReads = (reads: FilmReads): SentReads => ({ looked: [...reads.looked], listed: [...reads.listed], env: [...reads.env], unknown: [...reads.unknown] })

/** Add what another process saw. Returns true when something of it is new. */
export function addReads(to: FilmReads, from: SentReads): boolean {
    const size = () => to.looked.size + to.listed.size + to.env.size + to.unknown.size
    const before = size()
    // The first look counts: a file that came later was not there for the film.
    for (const [path, there] of from.looked) if (!to.looked.has(path)) to.looked.set(path, there)
    for (const path of from.listed) to.listed.add(path)
    for (const name of from.env) to.env.add(name)
    for (const reason of from.unknown) to.unknown.add(reason)
    return size() > before
}

const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex')

/** The folder of this command line: dist/ in the package, and src/ in the repository. */
const THIS = fileURLToPath(import.meta.url)
const HERE = dirname(THIS)

/** The loader of TypeScript keeps what it made of each module there. The modules are in the list, and a copy is not. */
const LOADER_CACHE = join(tmpdir(), 'tsx-')

/** The files of the calls that led here, the nearest one first. A part of Node is 'node:...'. */
function callers(): string[] {
    const limit = Error.stackTraceLimit
    Error.stackTraceLimit = 60
    const here: { stack?: string } = {}
    Error.captureStackTrace(here, callers)
    Error.stackTraceLimit = limit
    return (here.stack ?? '').split('\n').slice(1).map((line) => {
        const call = line.trim().replace(/^at (?:async )?/, '')
        const place = (call.endsWith(')') ? call.slice(call.indexOf('(') + 1, -1) : call).replace(/:\d+:\d+$/, '')
        try {
            return place.startsWith('file:') ? fileURLToPath(place) : place
        } catch {
            return place
        }
    })
}

/** Code that the author of the film wrote: no part of Node, of the library or of another package. */
const ownCode = (path: string, library: readonly string[]): boolean => isAbsolute(path) && !path.includes(`${sep}node_modules${sep}`) && !path.startsWith(LOADER_CACHE) && !library.some((folder) => inside(path, folder))

const LOOKS = ['readFileSync', 'readFile', 'openSync', 'open', 'createReadStream', 'openAsBlob', 'existsSync', 'exists', 'statSync', 'stat', 'lstatSync', 'lstat', 'accessSync', 'access',
    'realpathSync', 'realpath', 'readlinkSync', 'readlink', 'copyFileSync', 'copyFile', 'cpSync', 'cp']
const LISTS = ['readdirSync', 'readdir', 'opendirSync', 'opendir', 'globSync', 'glob']
/** Calls whose work a watch does not see: other programs, other threads, sockets and databases. */
const UNSEEN: readonly (readonly [module: string, calls: readonly string[], what: string])[] = [
    ['worker_threads', ['Worker'], 'it runs another thread'], ['http', ['request', 'get'], 'it asks a network'], ['https', ['request', 'get'], 'it asks a network'],
    ['http2', ['connect'], 'it asks a network'], ['net', ['connect', 'createConnection'], 'it asks a network'], ['tls', ['connect'], 'it asks a network'],
    ['dgram', ['createSocket'], 'it asks a network'], ['sqlite', ['DatabaseSync'], 'it reads a database'],
]
/** Values that are other ones each time. */
const CHANCE = ['randomUUID', 'randomBytes', 'randomInt', 'randomFill', 'randomFillSync', 'getRandomValues'], NO_SEED = 'it takes a random number with no seed', CLOCK = 'it reads the clock'
const PROGRAMS = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']

export interface ReadWatch {
    /** From now, note only what the code of the film does. The render itself reads and writes files. */
    framesOnly(): void
    /** From now, note everything again. */
    all(): void
    stop(): void
}

/** Note what a film reads in this process, from now until `stop`. A film loads its images, its fonts and its data here. */
export function watchReads(reads: FilmReads, library: readonly string[]): ReadWatch {
    let frames = false
    const counts = () => !frames || callers().some((path) => ownCode(path, library))
    // esbuild compiles the modules of the film in a program or a thread of its own, and it reads nothing else.
    const ofCompiler = () => /[\\/]esbuild[\\/]lib[\\/]main\.js$/.test(callers().find((path) => path !== THIS) ?? '')
    const pathOf = (path: unknown): string | undefined => {
        try {
            if (typeof path === 'string' || Buffer.isBuffer(path)) return resolve(String(path))
            if (path instanceof URL && path.protocol === 'file:') return fileURLToPath(path)
        } catch {
            // The call itself says what is wrong with the path.
        }
        return undefined
    }
    const exists = fs.existsSync
    const undo: (() => void)[] = []
    const watch = (owner: Record<string, unknown>, names: readonly string[], note: (name: string, args: readonly unknown[]) => void) => {
        for (const name of names) {
            const own = owner[name] as ((...args: unknown[]) => unknown) | undefined
            const place = Object.getOwnPropertyDescriptor(owner, name)
            // A few names only lead to a call that is watched at its own place.
            if (typeof own !== 'function' || (place && !place.writable)) continue
            const watched = function (this: unknown, ...args: unknown[]) {
                note(name, args)
                return new.target ? Reflect.construct(own, args, new.target === watched ? own : new.target) as unknown : own.apply(this, args)
            }
            // The properties of the function stay, such as the one that util.promisify reads.
            owner[name] = Object.defineProperties(watched, Object.getOwnPropertyDescriptors(own))
            undo.push(() => { if (owner[name] === watched) owner[name] = own })
        }
    }
    const look = (_name: string, args: readonly unknown[]) => {
        const path = pathOf(args[0])
        if (path !== undefined && !path.startsWith(LOADER_CACHE) && !reads.looked.has(path) && counts()) reads.looked.set(path, exists(path))
    }
    const list = (name: string, args: readonly unknown[]) => {
        const options = args[1] as { recursive?: boolean } | undefined
        if (name.startsWith('glob') || (typeof options === 'object' && options?.recursive)) {
            if (counts()) reads.unknown.add(`it lists a folder and the folders in it (${name})`)
            return
        }
        const path = pathOf(args[0])
        if (path !== undefined && !path.startsWith(LOADER_CACHE) && counts()) reads.listed.add(path)
    }
    for (const owner of [fs, fs.promises] as unknown as Record<string, unknown>[]) {
        watch(owner, LOOKS, look)
        watch(owner, LISTS, list)
    }
    watch(childProcess as unknown as Record<string, unknown>, PROGRAMS, (_name, args) => {
        if (!ofCompiler() && counts()) reads.unknown.add(`it runs a program (${basename(String(args[0]).trim().split(/\s/)[0]!)})`)
    })
    watch(globalThis as unknown as Record<string, unknown>, ['fetch'], (_name, args) => {
        const address = String(args[0] instanceof Request ? args[0].url : args[0])
        if (/^https?:/i.test(address) && counts()) reads.unknown.add(`it asks a network (${new URL(address).host})`)
    })
    const require = createRequire(import.meta.url)
    for (const [name, calls, what] of UNSEEN) {
        // Node of an older version does not have all of them.
        let part: Record<string, unknown> | undefined
        try { part = require(`node:${name}`) as Record<string, unknown> } catch { continue }
        watch(part, calls, (_call, args) => {
            // The loader of TypeScript talks with its own process through a pipe, which has a path and no port.
            const pipe = name === 'net' && (typeof args[0] === 'string' || (args[0] as { path?: unknown } | undefined)?.path !== undefined)
            if (pipe ? callers().some((path) => ownCode(path, library)) : !ofCompiler() && counts()) reads.unknown.add(what)
        })
    }
    /** Code of the author asks, or a package that it called. Vizmatic measures its own time, and so do the loader and Node. */
    const asks = (what: string) => {
        for (const path of callers()) {
            if (what === CLOCK && path.startsWith('node:')) return false
            if (path === THIS || !isAbsolute(path)) continue
            if (library.some((folder) => inside(path, folder)) || /[\\/]node_modules[\\/](?:tsx|esbuild)[\\/]/.test(path)) return false
            if (ownCode(path, library)) return true
        }
        return false
    }
    const chance = (what: string) => () => { if (!reads.unknown.has(what) && asks(what)) reads.unknown.add(what) }
    watch(Math as unknown as Record<string, unknown>, ['random'], chance(NO_SEED))
    for (const owner of [require('node:crypto'), globalThis.crypto] as Record<string, unknown>[]) watch(owner, CHANCE, chance(NO_SEED))
    watch(Date as unknown as Record<string, unknown>, ['now'], chance(CLOCK))
    watch(performance as unknown as Record<string, unknown>, ['now'], chance(CLOCK))
    const ownDate = globalThis.Date
    globalThis.Date = new Proxy(ownDate, {
        construct(target, args, made) {
            if (args.length === 0) chance(CLOCK)()
            return Reflect.construct(target, args, made) as Date
        },
        apply(target) {
            chance(CLOCK)()
            return target()
        },
    })
    undo.push(() => { globalThis.Date = ownDate })
    const env = process.env
    const readsEnv = (name?: string) => {
        // The nearest call is the code that reads the variable. A library that a film calls reads variables of its own.
        if (name !== undefined && reads.env.has(name)) return
        const caller = callers().find((path) => path !== THIS && !path.startsWith('<anonymous>') && path !== 'native' && path !== '')
        if (caller === undefined || !ownCode(caller, library)) return
        if (name === undefined) reads.unknown.add('it reads all variables of the environment')
        else reads.env.add(name)
    }
    process.env = new Proxy(env, {
        get(target, name) {
            if (typeof name === 'string') readsEnv(name)
            return Reflect.get(target, name) as unknown
        },
        has(target, name) {
            if (typeof name === 'string') readsEnv(name)
            return Reflect.has(target, name)
        },
        ownKeys(target) {
            readsEnv()
            return Reflect.ownKeys(target)
        },
    })
    // A module that imports a function by its name gets the watched one too.
    syncBuiltinESMExports()
    return {
        framesOnly() { frames = true },
        all() { frames = false },
        stop() {
            for (const back of undo.splice(0)) back()
            process.env = env
            syncBuiltinESMExports()
        },
    }
}

const CODE = new Set(['.js', '.cjs', '.mjs', '.jsx', '.ts', '.tsx', '.mts', '.cts'])

/** The modules of a film, from its bundle. A module with a computed name is not in it, and the watch sees its file. */
async function filmModules(file: string): Promise<string[] | undefined> {
    const folder = await folderOf(file)
    try {
        const { metafile } = await loadEsbuild().build({
            entryPoints: [file], bundle: true, write: false, metafile: true, platform: 'node', format: 'esm', target: 'es2022',
            absWorkingDir: folder, outfile: 'film.js', logLevel: 'silent', jsx: 'automatic', loader: { '.node': 'empty' },
            external: ['vizmatic', 'vizmatic/*'],
        })
        return Object.keys(metafile.inputs).filter((path) => !path.includes(':')).map((path) => resolve(folder, path)).sort()
    } catch {
        return undefined
    }
}

async function treeFiles(folder: string, wanted: (name: string) => boolean): Promise<string[]> {
    const found: string[] = []
    for (const entry of await readdir(folder, { withFileTypes: true }).catch(() => [])) {
        const path = join(folder, entry.name)
        if (entry.isDirectory()) found.push(...await treeFiles(path, wanted))
        else if (wanted(entry.name)) found.push(path)
    }
    return found.sort()
}

/** The folders of the library: the one of this command line, and the one of the engine that the film imports, when it has its own. */
export async function libraryFolders(file: string): Promise<string[]> {
    const folders = [HERE]
    // The folder is found by hand: a process that loads films resolves the name of the package in a way of its own.
    for (let folder = dirname(file); ; folder = dirname(folder)) {
        const engine = await realpath(join(folder, 'node_modules', 'vizmatic', 'dist')).catch(() => undefined)
        if (engine) {
            if (!folders.includes(engine)) folders.push(engine)
            return folders
        }
        // A film with no package of its own runs on the engine beside this command line.
        if (dirname(folder) === folder) return folders
    }
}

async function libraryHash(folders: readonly string[]): Promise<string> {
    const hash = createHash('sha256')
    for (const folder of folders) {
        const files = [
            ...await treeFiles(folder, (name) => CODE.has(extname(name)) && !name.endsWith('.d.ts')),
            ...await treeFiles(join(folder, '..', 'assets', 'fonts'), () => true),
            ...await treeFiles(join(folder, '..', 'tools', 'narration'), (name) => name.endsWith('.py')),
            // The versions of the packages that rasterize and encode are in this file.
            join(folder, '..', 'package.json'),
        ]
        for (const path of files) hash.update(`${relative(folder, path)}\0`).update(await readFile(path).catch(() => '')).update('\0')
    }
    return hash.digest('hex')
}

/** One name for the library that a film runs on. */
export const filmLibrary = async (file: string): Promise<string> => libraryHash(await libraryFolders(file))

function inside(path: string, folder: string): boolean {
    const from = relative(folder, path)
    return from !== '' && !from.startsWith('..') && !isAbsolute(from)
}

/** The folder of the film file. Node names a module by its real path, so the paths of the film count from there. */
const folderOf = async (file: string): Promise<string> => realpath(dirname(file)).catch(() => dirname(file))

/** The names in a folder. Undefined when it is not there. */
async function listing(path: string): Promise<string | undefined> {
    const names = await readdir(path).catch(() => undefined)
    return names && sha256(JSON.stringify(names.sort()))
}

/** What is at a path now: the hash of a file, 'folder', or undefined. A device or a pipe has no end, so it has no hash. */
async function contentOf(path: string): Promise<string | undefined> {
    const kind = await stat(path).catch(() => undefined)
    if (!kind) return undefined
    if (kind.isDirectory()) return 'folder'
    return kind.isFile() ? sha256(await readFile(path)) : 'device'
}

/** What a film is made from, with what a watch saw. */
export async function readFilmInputs(file: string, reads: FilmReads): Promise<FilmInputs> {
    const folder = await folderOf(file), library = await libraryFolders(file)
    const shown = (path: string) => relative(folder, path).split(sep).join('/')
    const unknown = new Set(reads.unknown)
    // The package that holds a folder of the library is the library too: its fonts and its package.json.
    const packages = library.map((path) => dirname(path))
    const outside = (path: string) => !packages.some((root) => inside(path, root) && !inside(file, root))
    const looked = [...reads.looked].filter(([path]) => outside(path))
    const modules = await filmModules(file)
    if (!modules) unknown.add('its modules cannot be listed')
    const files: Record<string, string> = {}, folders: Record<string, string> = {}, absent: string[] = []
    for (const path of modules ?? []) {
        const content = await contentOf(path)
        if (content) files[shown(path)] = content
        else unknown.add(`${shown(path)} went away while the film was read`)
    }
    for (const [path, there] of looked.sort(([a], [b]) => (a < b ? -1 : 1))) {
        if (files[shown(path)] !== undefined) continue
        const content = await contentOf(path)
        if (there !== (content !== undefined)) unknown.add(`${shown(path)} ${there ? 'went away' : 'came'} while the film was read`)
        else if (content === 'device') unknown.add(`it reads ${path}, which is no file`)
        else if (content === undefined) absent.push(shown(path))
        else files[shown(path)] = content
    }
    for (const path of [...reads.listed].filter(outside).sort()) {
        const names = await listing(path)
        if (names) folders[shown(path)] = names
        else absent.push(shown(path))
    }
    return { library: await libraryHash(library), files, folders, absent, env: [...reads.env].sort(), unknown: [...unknown].sort() }
}

/** What changed since the inputs were read, or undefined when nothing did. The caller compares the environment. `base` is the folder that the paths count from, when it is not the folder of the file. */
export async function changedInput(file: string, inputs: FilmInputs, base?: string): Promise<string | undefined> {
    const folder = base ?? await folderOf(file), at = (path: string) => resolve(folder, path)
    if (inputs.unknown.length > 0) return inputs.unknown[0]
    for (const [path, content] of Object.entries(inputs.files)) {
        const now = await contentOf(at(path))
        if (now === undefined) return `${path} is gone`
        if (now !== content) return `${path} changed`
    }
    for (const [path, names] of Object.entries(inputs.folders)) if (await listing(at(path)) !== names) return `the names in ${path || 'the folder of the film'} changed`
    for (const path of inputs.absent) if (await contentOf(at(path)) !== undefined) return `${path} is new`
    // A new file can take the place of a module with the same name.
    const modules = await filmModules(file)
    if (!modules) return 'its modules cannot be listed'
    for (const path of modules) {
        const name = relative(folder, path).split(sep).join('/')
        if (inputs.files[name] === undefined) return `${name} is new`
    }
    if (await filmLibrary(file) !== inputs.library) return 'Vizmatic changed'
    return undefined
}

/** The first path that the film is made from and that was written after a time of the file system, or undefined. */
export async function writtenSince(file: string, inputs: FilmInputs, time: number, base?: string): Promise<string | undefined> {
    const folder = base ?? await folderOf(file)
    for (const path of [...Object.keys(inputs.files).filter((one) => inputs.files[one] !== 'folder'), ...Object.keys(inputs.folders)]) {
        if (await isWrittenSince(resolve(folder, path), time)) return path || 'the folder of the film'
    }
    return undefined
}

/** A file can be put in place with an old time of its content, so the time of its entry counts too. */
export async function isWrittenSince(path: string, time: number): Promise<boolean> {
    const found = await stat(path).catch(() => undefined)
    return found !== undefined && Math.max(found.mtimeMs, found.ctimeMs) >= time
}
