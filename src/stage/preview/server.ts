import { existsSync, statSync, watch, type FSWatcher } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { viewOfTables, withParts } from '../parts-entry'
import { previewPage } from './page'

export interface PreviewOptions {
    file: string
    /** Port to listen on. The default is the first free port from 4310, skipping 4173. */
    port?: number
    log?: (line: string) => void
}

export interface PreviewHandle {
    url: string
    port: number
    /** Open the preview in the default browser. */
    open(): Promise<void>
    close(): Promise<void>
}

interface EsbuildMessage {
    text: string
    location?: { file: string; line: number; column: number; lineText: string } | null
}

interface EsbuildResult {
    errors: EsbuildMessage[]
    warnings: EsbuildMessage[]
    outputFiles?: { path: string; contents: Uint8Array }[]
    metafile?: { inputs: Record<string, unknown> }
}

interface EsbuildContext {
    rebuild(): Promise<EsbuildResult>
    dispose(): Promise<void>
}

interface EsbuildApi {
    context(options: Record<string, unknown>): Promise<EsbuildContext>
    build(options: Record<string, unknown>): Promise<EsbuildResult>
}

/** The port used by another local app on the developer's machine, and by Vite's preview. */
const RESERVED_PORT = 4173
const FIRST_PORT = 4310
const PORT_ATTEMPTS = 60
const REBUILD_DELAY_MS = 40
const MAX_LOG_BODY_BYTES = 64 * 1024

/** Strip terminal escape sequences and control characters from browser-supplied log strings. */
export function sanitizePreviewLogText(value: unknown): string {
    return String(value ?? '')
        .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
        .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
        .replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')
        .slice(0, 8_000)
}

function here(): string {
    return typeof __dirname !== 'undefined' ? __dirname : dirname(fileURLToPath(import.meta.url))
}

/** esbuild ships with tsx, so it can sit beside the package or below tsx. */
function loadEsbuild(): EsbuildApi {
    const from = createRequire(join(here(), 'noop.js'))
    try {
        return from('esbuild') as EsbuildApi
    } catch {
        const tsx = from.resolve('tsx/package.json')
        return createRequire(tsx)('esbuild') as EsbuildApi
    }
}

function findUp(start: string, target: string): string | null {
    let directory = start
    for (let depth = 0; depth < 8; depth++) {
        const candidate = join(directory, target)
        if (existsSync(candidate)) return candidate
        const parent = dirname(directory)
        if (parent === directory) return null
        directory = parent
    }
    return null
}

const TYPES: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.ttf': 'font/ttf', '.otf': 'font/otf', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.map': 'application/json' }

/** The browser engine: prebuilt in a package, or built on demand when running from source. */
async function loadEngine(esbuild: EsbuildApi): Promise<Map<string, Uint8Array>> {
    const files = new Map<string, Uint8Array>()
    const source = join(here(), '..', 'browser.ts')
    const built = findUp(here(), 'dist/stage-browser/stage.js')
    if (existsSync(source)) {
        const result = await esbuild.build({
            entryPoints: { stage: source }, bundle: true, splitting: true, format: 'esm', target: 'es2022',
            platform: 'browser', outdir: '/stage', write: false, chunkNames: '[name]-[hash]', logLevel: 'silent',
        })
        for (const file of result.outputFiles ?? []) files.set(basename(file.path), file.contents)
        return files
    }
    if (!built) throw new Error('The browser engine is missing from this package. Reinstall vizmatic.')
    const { readdir } = await import('node:fs/promises')
    for (const name of await readdir(dirname(built))) {
        if (extname(name) === '.js') files.set(name, await readFile(join(dirname(built), name)))
    }
    return files
}

/** Where the page finds the files beside the film. The version in it makes the page read a file again after a build. */
const FILM_FILES = '/film-files/'

/** Is a file in a folder, or in a folder of it? */
function inside(folder: string, file: string): boolean {
    const way = relative(folder, file)
    return way !== '' && !way.startsWith('..') && !isAbsolute(way)
}

/** The address of a module of the film. The page has one module, so each module of the film gets its own variable. */
const MODULE_URL = '__vizmatic_module_url'
const MODULE_URL_LINE = new RegExp(`^var ${MODULE_URL} = location\\.origin \\+ "(?:[^"\\\\]|\\\\.)*"; `)

/** Put the address before the first statement, on its line, so that the line of an error stays right. */
function withModuleUrl(source: string, address: string): string {
    const start = source.startsWith('#!') ? source.indexOf('\n') + 1 || source.length : 0
    return `${source.slice(0, start)}var ${MODULE_URL} = location.origin + ${JSON.stringify(address)}; ${source.slice(start)}`
}

function formatBuildError(file: string, errors: readonly EsbuildMessage[]): string {
    return errors.map((error) => {
        if (!error.location) return error.text
        const { file: at, line } = error.location
        const added = MODULE_URL_LINE.exec(error.location.lineText)?.[0].length ?? 0
        const column = Math.max(0, error.location.column - added), lineText = error.location.lineText.slice(added)
        const caret = `${' '.repeat(column)}^`
        return `${at}:${line}:${column + 1}: ${error.text}\n\n    ${lineText}\n    ${caret}`
    }).join('\n\n') || `Could not build ${file}.`
}

function listen(server: Server, port: number): Promise<number> {
    return new Promise((done, fail) => {
        const onError = (error: NodeJS.ErrnoException) => fail(error)
        server.once('error', onError)
        server.listen(port, '127.0.0.1', () => {
            server.removeListener('error', onError)
            const address = server.address()
            done(typeof address === 'object' && address ? address.port : port)
        })
    })
}

async function bindPort(server: Server, requested?: number): Promise<number> {
    if (requested !== undefined) {
        const bound = await listen(server, requested)
        if (requested === 0 && bound === RESERVED_PORT) {
            await new Promise((done) => server.close(done))
            return bindPort(server, 0)
        }
        return bound
    }
    for (let port = FIRST_PORT; port < FIRST_PORT + PORT_ATTEMPTS; port++) {
        if (port === RESERVED_PORT) continue
        try {
            return await listen(server, port)
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error
        }
    }
    throw new Error(`No free port from ${FIRST_PORT}. Pass one with --port.`)
}

/** Serve a live preview of a film. Saving any file it imports rebuilds it and keeps the playhead. */
export async function startPreview(options: PreviewOptions): Promise<PreviewHandle> {
    const file = resolve(options.file)
    if (!existsSync(file) || !statSync(file).isFile()) throw new Error(`Film file not found: ${options.file}`)
    const log = options.log ?? (() => {})
    const esbuild = loadEsbuild()
    const engine = await loadEngine(esbuild)
    const fonts = findUp(here(), 'assets/fonts')
    if (!fonts) throw new Error('Bundled fonts are missing from this package. Reinstall vizmatic.')

    const clients = new Set<ServerResponse>()
    let version = 0
    let bundle: Uint8Array | null = null
    let lastError: string | null = null

    const send = (client: ServerResponse, event: string, data: unknown) => {
        client.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
    }
    const broadcast = (event: string, data: unknown) => {
        for (const client of clients) send(client, event, data)
    }

    const context = await esbuild.context({
        entryPoints: [file],
        bundle: true,
        format: 'esm',
        target: 'es2022',
        platform: 'browser',
        write: false,
        metafile: true,
        outfile: '/film.js',
        sourcemap: 'inline',
        logLevel: 'silent',
        jsx: 'automatic',
        define: { 'import.meta.url': MODULE_URL, ...viewOfTables() },
        plugins: [{
            name: 'vizmatic-preview',
            setup(build: {
                onResolve: (options: { filter: RegExp }, callback: (args: { path: string; importer: string }) => unknown) => void
                onLoad: (options: { filter: RegExp }, callback: (args: { path: string }) => Promise<unknown>) => void
            }) {
                // `new URL('./fonts/Anton.ttf', import.meta.url)` is a file beside the module, and the page has one module.
                build.onLoad({ filter: /\.[mc]?[jt]sx?$/ }, async (args) => {
                    const source = await readFile(args.path, 'utf8')
                    if (!source.includes('import.meta')) return undefined
                    return { contents: withModuleUrl(source, `${FILM_FILES}${version + 1}${pathToFileURL(args.path).pathname}`), loader: /\.[mc]?tsx?$/.test(args.path) ? (args.path.endsWith('x') ? 'tsx' : 'ts') : args.path.endsWith('x') ? 'jsx' : 'js' }
                })
                // Films share the page's engine, because the engine's clock is module state.
                build.onResolve({ filter: /^vizmatic\/stage$/ }, () => ({ path: '/stage/stage.js', external: true }))
                withParts(build, '/stage/stage.js')
                build.onResolve({ filter: /^vizmatic(\/stage\/export)?$/ }, (args) => ({
                    errors: [{ text: `A film preview runs in the browser, so it can only import "vizmatic/stage", "vizmatic/parts" and "vizmatic/tabletop", not "${args.path}".` }],
                }))
            },
        }],
    })

    const directories = new Map<string, FSWatcher>()
    let inputs = new Set<string>([file])
    // The fonts and the pictures that the page has read. An edit of one builds the film again.
    const read = new Set<string>()
    const syncWatchers = () => {
        for (const input of [...inputs, ...read]) {
            const directory = dirname(input)
            if (directories.has(directory)) continue
            const watcher = watch(directory, (_event, name) => {
                // Editors often save by replacing the file, so watch folders and match by name.
                const changed = name && join(directory, name.toString())
                if (changed && (inputs.has(changed) || read.has(changed))) schedule()
            })
            watcher.on('error', (error) => log(`Watch error for ${directory}: ${error.message}`))
            directories.set(directory, watcher)
        }
    }

    let timer: NodeJS.Timeout | null = null
    let building = false
    let queued = false
    const schedule = () => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => void rebuild(), REBUILD_DELAY_MS)
    }

    const rebuild = async (): Promise<void> => {
        if (building) {
            queued = true
            return
        }
        building = true
        const started = performance.now()
        try {
            const result = await context.rebuild().catch((error: { errors?: EsbuildMessage[]; message?: string }) => ({
                errors: error.errors ?? [{ text: error.message ?? String(error) }], warnings: [],
                outputFiles: undefined, metafile: undefined,
            } as EsbuildResult))
            if (result.errors.length > 0) {
                lastError = formatBuildError(relative(process.cwd(), file), result.errors)
                log(`Build failed:\n${lastError}`)
                broadcast('build-error', { message: lastError })
                return
            }
            lastError = null
            bundle = result.outputFiles?.find((output) => output.path.endsWith('film.js'))?.contents ?? result.outputFiles?.[0]?.contents ?? null
            if (result.metafile) {
                const cwd = process.cwd()
                inputs = new Set(Object.keys(result.metafile.inputs)
                    .filter((input) => !input.includes('node_modules'))
                    .map((input) => resolve(cwd, input)))
                inputs.add(file)
                syncWatchers()
            }
            version += 1
            log(`Built ${relative(process.cwd(), file)} in ${Math.round(performance.now() - started)} ms`)
            broadcast('build', { version })
        } finally {
            building = false
            if (queued) {
                queued = false
                void rebuild()
            }
        }
    }

    const respond = (response: ServerResponse, status: number, type: string, body: string | Uint8Array) => {
        response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' })
        response.end(body)
    }

    let port = 0

    const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
        // Only pages on this machine may talk to the server, which protects against DNS rebinding.
        const host = (request.headers.host ?? '').replace(/:\d+$/, '')
        if (host !== '127.0.0.1' && host !== 'localhost') {
            respond(response, 403, 'text/plain; charset=utf-8', 'Forbidden')
            return
        }
        const url = new URL(request.url ?? '/', 'http://127.0.0.1')
        const path = url.pathname
        if (path === '/') {
            respond(response, 200, 'text/html; charset=utf-8', previewPage(basename(file)))
        } else if (path === '/events') {
            response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' })
            clients.add(response)
            request.on('close', () => clients.delete(response))
            if (lastError) send(response, 'build-error', { message: lastError })
            else if (bundle) send(response, 'build', { version })
        } else if (path === '/film.js') {
            if (bundle) respond(response, 200, TYPES['.js']!, bundle)
            else respond(response, 503, 'text/plain; charset=utf-8', lastError ?? 'The film has not been built yet.')
        } else if (path.startsWith(FILM_FILES)) {
            // Only a font or a picture, and only one in a folder of the film or of a module that it imports.
            const address = /^\/film-files\/\d+(\/.+)$/.exec(path)?.[1]
            let target: string | null = null
            try { target = address ? fileURLToPath(new URL(`file://${address}`)) : null } catch { target = null }
            // A link is of the type of the file at its end. A folder of fonts can be a link that leads out of the folder of the film, and a picture cannot be behind one. A file that is not there yet has no end.
            const end = target && await realpath(target).catch(() => null), typeOf = (at: string | null) => (at ? TYPES[extname(at).toLowerCase()] : undefined), of = (kind: string) => [target, end ?? target].every((at) => typeOf(at)?.startsWith(kind))
            const isFont = of('font/'), isPicture = of('image/'), type = typeOf(isPicture ? end ?? target : target)
            let allowed = false
            if (isFont || isPicture) for (const folder of new Set([...inputs].map((input) => dirname(input)))) allowed ||= isPicture && end ? inside(await realpath(folder).catch(() => folder), end) : inside(folder, target!)
            const bytes = allowed && end ? await readFile(end).catch(() => null) : null
            // A file that is not there yet builds the film again when it comes.
            if (allowed && existsSync(dirname(target!))) {
                read.add(target!)
                syncWatchers()
            }
            if (bytes) respond(response, 200, type!, bytes)
            else {
                const reason = allowed ? 'The file is not there' : isFont || isPicture ? `The preview serves a ${isFont ? 'font' : 'picture'} from the folder of the film, or from a folder in it. Move this ${isFont ? 'font' : 'picture'} there` : 'The preview serves .ttf, .otf, .png, .jpg and .gif files'
                respond(response, 404, 'text/plain; charset=utf-8', `${reason}: ${target ?? path}`)
            }
        } else if (path.includes('/assets/fonts/')) {
            const name = basename(path)
            const bytes = await readFile(join(fonts, name)).catch(() => null)
            if (bytes) respond(response, 200, TYPES['.ttf']!, bytes)
            else respond(response, 404, 'text/plain; charset=utf-8', `Font not found: ${name}`)
        } else if (path.startsWith('/stage/')) {
            const bytes = engine.get(basename(path))
            if (bytes) respond(response, 200, TYPES['.js']!, bytes)
            else respond(response, 404, 'text/plain; charset=utf-8', `Not found: ${path}`)
        } else if (path === '/log' && request.method === 'POST') {
            const fetchSite = request.headers['sec-fetch-site']
            const origin = request.headers.origin
            const allowedOrigins = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`])
            if ((typeof fetchSite === 'string' && fetchSite !== 'same-origin' && fetchSite !== 'none')
                || (typeof origin === 'string' && !allowedOrigins.has(origin))) {
                respond(response, 403, 'text/plain; charset=utf-8', 'Forbidden')
                return
            }
            const chunks: Buffer[] = []
            let totalBytes = 0
            for await (const chunk of request) {
                const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
                totalBytes += buf.byteLength
                if (totalBytes > MAX_LOG_BODY_BYTES) {
                    respond(response, 413, 'text/plain; charset=utf-8', 'Payload too large')
                    request.destroy()
                    return
                }
                chunks.push(buf)
            }
            let body: { kind?: string; message?: unknown }
            try {
                body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as { kind?: string; message?: unknown }
            } catch {
                respond(response, 400, 'text/plain; charset=utf-8', 'Invalid JSON')
                return
            }
            if (body.kind === 'error') log(`Film error:\n${sanitizePreviewLogText(body.message)}`)
            else if (body.kind === 'compiled' && body.message && typeof body.message === 'object') {
                const info = body.message as { ms?: unknown; errors?: unknown; warnings?: unknown; duration?: unknown }
                const ms = Number(info.ms) || 0
                const errors = Number(info.errors) || 0
                const warnings = Number(info.warnings) || 0
                const duration = Number(info.duration) || 0
                const issues = errors + warnings > 0 ? `, check found ${errors} error(s) and ${warnings} warning(s)` : ''
                log(`Compiled in the browser in ${Math.round(ms)} ms (${duration.toFixed(1)}s long${issues})`)
            }
            respond(response, 204, 'text/plain; charset=utf-8', '')
        } else {
            respond(response, 404, 'text/plain; charset=utf-8', 'Not found')
        }
    }

    const server = createServer((request, response) => {
        handle(request, response).catch((error) => {
            log(`Preview server error: ${error instanceof Error ? error.message : String(error)}`)
            if (!response.headersSent) respond(response, 500, 'text/plain; charset=utf-8', 'Server error')
            else response.end()
        })
    })
    try {
        port = await bindPort(server, options.port)
        await rebuild()
    } catch (error) {
        if (timer) clearTimeout(timer)
        for (const watcher of directories.values()) watcher.close()
        await context.dispose().catch(() => {})
        server.close()
        throw error
    }
    const url = `http://127.0.0.1:${port}/`

    return {
        url,
        port,
        async open() {
            const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
            const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url]
            const child = spawn(command, args, { stdio: 'ignore', detached: true })
            child.on('error', (error) => log(`Could not open browser (${command}): ${error.message}`))
            child.unref()
        },
        async close() {
            if (timer) clearTimeout(timer)
            for (const watcher of directories.values()) watcher.close()
            for (const client of clients) client.end()
            clients.clear()
            await context.dispose()
            await new Promise<void>((done) => {
                server.close(() => done())
                server.closeAllConnections?.()
            })
        },
    }
}
