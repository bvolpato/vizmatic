/**
 * Loads bundled fonts in both environments. Node reads them from the package.
 * Browsers fetch them relative to `setAssetBase`, or to the module by default.
 */
let assetBase: string | null = null

/** Tell the browser build where fonts live. The URL must end with a slash. */
export function setAssetBase(url: string): void {
    assetBase = url
}

function isNodeRuntime(): boolean {
    return typeof process !== 'undefined' && process.release?.name === 'node'
}

export function filePathToUrl(filePath: string): string {
    const normalized = filePath.replace(/\\/g, '/')
    const encoded = encodeURI(normalized).replace(/#/g, '%23').replace(/\?/g, '%3F')
    return encoded.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`
}

function moduleUrl(): string {
    // The CommonJS build defines import.meta.url as undefined, and __filename exists instead.
    const url: string | undefined = import.meta.url
    if (url) return url
    return typeof __filename !== 'undefined' ? filePathToUrl(__filename) : 'file:///'
}

async function nodeRead(relative: string): Promise<ArrayBuffer> {
    // A computed specifier keeps browser bundlers from following Node modules.
    const fsName = 'node:fs/promises', pathName = 'node:path', urlName = 'node:url'
    const [fs, path, url] = await Promise.all([import(fsName), import(pathName), import(urlName)])
    const currentFile: string = import.meta.url
        ? url.fileURLToPath(import.meta.url)
        : typeof __filename !== 'undefined'
            ? url.fileURLToPath(url.pathToFileURL(__filename).href)
            : url.fileURLToPath(moduleUrl())
    let directory: string = path.dirname(currentFile)
    for (let depth = 0; depth < 6; depth++) {
        const candidate = path.join(directory, 'assets', relative)
        try {
            const bytes: Uint8Array = await fs.readFile(candidate)
            return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        }
        directory = path.dirname(directory)
    }
    throw new Error(`Bundled asset not found: assets/${relative}`)
}

export async function loadBinaryAsset(relative: string): Promise<ArrayBuffer> {
    if (isNodeRuntime() && (assetBase === null || assetBase.startsWith('file:'))) return nodeRead(relative)
    const base = assetBase ?? new URL('./assets/', moduleUrl()).href
    const response = await fetch(new URL(relative, base))
    // Static hosts often answer a missing file with an HTML page and a 200 status.
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || type.includes('text/html')) {
        throw new Error(`Could not load ${relative} from ${response.url} (HTTP ${response.status}, ${type || 'no content type'}). Call setAssetBase() with the folder that holds fonts/.`)
    }
    return response.arrayBuffer()
}

const FILE_TIMEOUT_MS = 10_000
const MAX_FILE_BYTES = 64 * 1024 * 1024

/** The body of a response. It stops at the limit, so an address cannot fill the memory. */
async function bodyOf(response: Response, limit: number): Promise<Uint8Array<ArrayBuffer>> {
    const chunks: Uint8Array[] = [], reader = response.body?.getReader()
    let total = 0
    while (reader) {
        const { value, done } = await reader.read()
        if (done) break
        chunks.push(value)
        if ((total += value.length) > limit) {
            await reader.cancel()
            throw new Error(`the file is larger than ${limit / 1024 / 1024} MB`)
        }
    }
    const bytes = new Uint8Array(total)
    let at = 0
    for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.length }
    return bytes
}

/** Read a file of the film: a `URL`, a path, or an address. `network` is false in a film that must stay offline. */
export async function loadFile(source: string | URL, network = true): Promise<ArrayBuffer> {
    const address = source instanceof URL ? source.href : source
    if (isNodeRuntime() && !/^(https?|data|blob):/i.test(address)) {
        const fsName = 'node:fs/promises', urlName = 'node:url'
        const [fs, url] = await Promise.all([import(fsName), import(urlName)])
        const bytes: Uint8Array = await fs.readFile(/^file:/i.test(address) ? url.fileURLToPath(address) : address)
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    }
    // The site of the page is not another machine for the page.
    const remote = /^(https?:)?\/\//i.test(address), away = remote && !(typeof location !== 'undefined' && new URL(address, location.href).origin === location.origin)
    if (away && typeof process !== 'undefined' && (process.env?.VIZMATIC_DISABLE_NETWORK === '1' || process.env?.VIZMATIC_OFFLINE === '1')) throw new Error(`${address} is on the network, and the environment is offline. Save the file with the film`)
    if (away && !network) throw new Error(`${address} is on the network, and the film has imageNetwork: 'deny'. Save the file with the film`)
    const shown = address.length > 300 ? `${address.slice(0, 60)}...` : address
    let response: Response, bytes: Uint8Array<ArrayBuffer>
    try {
        response = await fetch(address, remote ? { signal: AbortSignal.timeout(FILE_TIMEOUT_MS) } : {})
        bytes = await bodyOf(response, MAX_FILE_BYTES)
    } catch (error) {
        throw new Error(`${shown}: ${(error as Error).name === 'TimeoutError' ? `it did not arrive in ${FILE_TIMEOUT_MS / 1000} seconds` : (error as Error).message}`)
    }
    const type = response.headers.get('content-type') ?? ''
    if (!response.ok || type.includes('text/html')) {
        // A server that says why says it in plain text, as `vizmatic preview` does.
        const reason = type.startsWith('text/plain') ? `. ${new TextDecoder().decode(bytes.subarray(0, 400))}` : ''
        throw new Error(`${shown} gave HTTP ${response.status}, ${type || 'no content type'}${reason}`)
    }
    return bytes.buffer
}
