/**
 * What the picture of a film is made from: the code of the film, the files that it reads, and the library.
 *
 * A render that takes the finished parts of an earlier run, and a build that leaves a picture as it is, must know that
 * nothing changed. A list that misses a file gives a wrong movie, so the list has two sources: the bundle of the film
 * names each module, and a watch on the file system names each file that the film reads while it compiles.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEsbuild } from './stage/gpu-source'

/** Plain data, so that a file can keep it. */
export interface FilmInputs {
    /** The hash of the library: the engine that the film imports, and this command line. */
    library: string
    /** The hash of each file, by its path from the folder of the film file. */
    files: Record<string, string>
}

const sha256 = (bytes: Uint8Array | string): string => createHash('sha256').update(bytes).digest('hex')

/** The folder of this command line: dist/ in the package, and src/ in the repository. */
const HERE = dirname(fileURLToPath(import.meta.url))

/** The loader of TypeScript keeps what it made of each module there. The modules are in the list, and a copy is not. */
const LOADER_CACHE = join(tmpdir(), 'tsx-')

export interface ReadWatch {
    /** The files that were read since the watch started, as absolute paths. */
    readonly files: ReadonlySet<string>
    stop(): void
}

/** Note each file that this process opens, from now until `stop`. A film loads its images, its fonts and its data in this process. */
export function watchReads(): ReadWatch {
    const files = new Set<string>()
    const note = (path: unknown) => {
        try {
            if (typeof path === 'string' || Buffer.isBuffer(path)) files.add(resolve(String(path)))
            else if (path instanceof URL && path.protocol === 'file:') files.add(fileURLToPath(path))
        } catch {
            // The call itself says what is wrong with the path.
        }
    }
    const undo: (() => void)[] = []
    const watch = (owner: Record<string, unknown>, names: readonly string[]) => {
        for (const name of names) {
            const own = owner[name] as (...args: unknown[]) => unknown
            const watched = function (this: unknown, ...args: unknown[]) {
                note(args[0])
                return own.apply(this, args)
            }
            // The properties of the function stay, such as the one that util.promisify reads.
            owner[name] = Object.defineProperties(watched, Object.getOwnPropertyDescriptors(own))
            undo.push(() => { if (owner[name] === watched) owner[name] = own })
        }
    }
    watch(fs as unknown as Record<string, unknown>, ['readFileSync', 'readFile', 'openSync', 'open', 'createReadStream'])
    watch(fs.promises as unknown as Record<string, unknown>, ['readFile', 'open'])
    // A module that imports a function by its name gets the watched one too.
    syncBuiltinESMExports()
    return {
        files,
        stop() {
            for (const back of undo.splice(0)) back()
            syncBuiltinESMExports()
        },
    }
}

/** Run work, and add the files that it reads to a list. */
export function watcher(reads: Set<string>): <T>(run: () => Promise<T>) => Promise<T> {
    return async (run) => {
        const watch = watchReads()
        try {
            return await run()
        } finally {
            watch.stop()
            for (const file of watch.files) reads.add(file)
        }
    }
}

/** The modules of a film, from its bundle. A film that cannot be bundled has no list, and nothing is known of it. */
async function moduleFiles(file: string): Promise<string[] | undefined> {
    const folder = dirname(file)
    try {
        const result = await loadEsbuild().build({
            entryPoints: [file], bundle: true, write: false, metafile: true, platform: 'node', format: 'esm', target: 'es2022',
            absWorkingDir: folder, outfile: 'film.js', logLevel: 'silent', jsx: 'automatic', loader: { '.node': 'empty' },
            external: ['vizmatic', 'vizmatic/*'],
        })
        return Object.keys(result.metafile.inputs).filter((path) => !path.includes(':')).map((path) => resolve(folder, path))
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

const CODE = new Set(['.js', '.cjs', '.mjs', '.ts', '.tsx', '.mts', '.cts'])

/** The folders of the library: the one of this command line, and the one of the engine that the film imports, when it has its own. */
async function libraryFolders(file: string): Promise<string[]> {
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
            // The versions of the packages that rasterize and encode are in this file.
            join(folder, '..', 'package.json'),
        ]
        for (const path of files) hash.update(`${relative(folder, path)}\0`).update(await readFile(path).catch(() => '')).update('\0')
    }
    return hash.digest('hex')
}

const inside = (path: string, folder: string): boolean => {
    const from = relative(folder, path)
    return from !== '' && !from.startsWith('..') && !isAbsolute(from)
}

/** What a film is made from, with the files that a watch saw. Undefined when nobody can know it. */
export async function readFilmInputs(file: string, reads: Iterable<string>): Promise<FilmInputs | undefined> {
    const modules = await moduleFiles(file)
    if (!modules) return undefined
    const folder = dirname(file), library = await libraryFolders(file)
    // The package that holds a folder of the library is the library too: its fonts and its package.json.
    const packages = library.map((path) => dirname(path))
    const files: Record<string, string> = {}
    const own = [...reads].filter((path) => !path.startsWith(LOADER_CACHE) && !packages.some((root) => inside(path, root) && !inside(file, root)))
    const paths = [...new Set([...modules, ...own])].sort()
    for (const path of paths) {
        // A file that is gone, such as a temporary one, cannot be compared. A device has no end.
        const bytes = (await stat(path).catch(() => undefined))?.isFile() ? await readFile(path) : undefined
        if (bytes) files[relative(folder, path).split(sep).join('/')] = sha256(bytes)
    }
    return { library: await libraryHash(library), files }
}

/** One name for all that a film is made from. */
export function inputsHash(inputs: FilmInputs): string {
    return sha256(JSON.stringify([inputs.library, Object.entries(inputs.files).sort(([a], [b]) => (a < b ? -1 : 1))]))
}

/** What changed since the inputs were read, or undefined when nothing did. */
export async function changedInput(file: string, inputs: FilmInputs): Promise<string | undefined> {
    const folder = dirname(file)
    for (const [path, hash] of Object.entries(inputs.files)) {
        const bytes = await readFile(resolve(folder, path)).catch(() => undefined)
        if (!bytes) return `${path} is gone`
        if (sha256(bytes) !== hash) return `${path} changed`
    }
    if (await libraryHash(await libraryFolders(file)) !== inputs.library) return 'Vizmatic changed'
    return undefined
}
