import { spawn, type ChildProcess } from 'node:child_process'
import { constants } from 'node:fs'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { StringDecoder } from 'node:string_decoder'
import type { Readable, Writable } from 'node:stream'

/** How long a browser may take to start. A machine with much to do is slow. */
const START_MS = 45_000

/** One browser for this process, with a page for each of its users. It closes with its last user. */
let shared: Promise<Chrome> | null = null

/** One user of the browser of this process. */
export class GpuBrowser {
    private closing: Promise<void> | undefined

    private constructor(private readonly chrome: Chrome, private readonly onFailure: (error: Error) => void) {}

    static async launch(onFailure: (error: Error) => void, signal?: AbortSignal): Promise<GpuBrowser> {
        for (;;) {
            if (signal?.aborted) throw new DOMException('The export was aborted', 'AbortError')
            const starting = shared ??= Chrome.start()
            let chrome: Chrome
            try { chrome = await starting } catch (error) {
                if (shared === starting) shared = null
                throw error
            }
            // It can close while this user waits for it.
            if (shared !== starting || !chrome.open) {
                if (shared === starting) shared = null
                continue
            }
            const browser = new GpuBrowser(chrome, onFailure)
            chrome.users.add(browser.onFailure)
            if (!signal?.aborted) return browser
            await browser.close()
        }
    }

    send<T = unknown>(method: string, params: object = {}, ms?: number): Promise<T> {
        if (this.closing) return Promise.reject(new Error('The GPU browser is closed'))
        return this.chrome.send<T>(method, params, ms)
    }

    close(): Promise<void> {
        return this.closing ??= (async () => {
            this.chrome.users.delete(this.onFailure)
            if (this.chrome.users.size > 0) return
            if (await shared?.catch(() => null) === this.chrome && this.chrome.users.size === 0) shared = null
            if (this.chrome.users.size === 0) await this.chrome.close()
        })()
    }
}

/** Control only browser lifetime and GPU discovery. Network tracing would copy every raw frame into CDP. */
class Chrome {
    readonly users = new Set<(error: Error) => void>()
    private serial = 0
    private readonly calls = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>()
    private readonly input: Writable
    private readonly exited: Promise<void>
    private closed = false
    private failure: Error | undefined
    private closing: Promise<void> | undefined
    private stderr = ''

    private constructor(private readonly child: ChildProcess, private readonly directory: string) {
        this.input = child.stdio[3] as Writable
        const output = child.stdio[4] as Readable
        const decoder = new StringDecoder('utf8')
        let buffered = ''
        output.on('data', chunk => {
            buffered += decoder.write(chunk)
            if (buffered.length > 4 * 1024 * 1024) { this.fail(new Error('GPU browser control message is too large')); return }
            for (let end = buffered.indexOf('\0'); end >= 0; end = buffered.indexOf('\0')) {
                const message = buffered.slice(0, end)
                buffered = buffered.slice(end + 1)
                try {
                    const reply = JSON.parse(message) as { id?: number; result?: unknown; error?: { message: string }; method?: string }
                    const call = reply.id === undefined ? undefined : this.calls.get(reply.id)
                    if (call) {
                        this.calls.delete(reply.id!); clearTimeout(call.timer)
                        if (reply.error) call.reject(new Error(reply.error.message))
                        else call.resolve(reply.result)
                    } else if (reply.method === 'Target.targetCrashed') this.fail(new Error('The GPU rendering page crashed'))
                } catch { this.fail(new Error('Invalid GPU browser control message')) }
            }
        })
        this.input.on('error', error => this.broke(error))
        output.on('error', error => this.broke(error))
        child.stderr?.on('data', chunk => { this.stderr = (this.stderr + chunk).slice(-4096) })
        this.exited = new Promise(resolve => {
            child.once('error', error => { this.fail(error); resolve() })
            child.once('close', code => {
                if (!this.closed) this.fail(new Error(`GPU browser exited (${code}): ${this.stderr.replace(/[\x00-\x1f\x7f]/g, ' ')}`))
                resolve()
            })
        })
    }

    get open(): boolean {
        return !this.closed && !this.failure
    }

    static async start(): Promise<Chrome> {
        const executable = await findBrowser()
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-gpu-'))
        let browser: Chrome | undefined
        try {
            const child = spawn(executable, [
                '--headless', '--enable-gpu', '--remote-debugging-pipe', `--user-data-dir=${directory}`,
                '--no-first-run', '--no-default-browser-check', '--no-startup-window', '--disable-extensions',
                '--disable-background-networking', '--disable-component-update', '--disable-dev-shm-usage',
                '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
                // A machine with no GPU draws with its processor, which can take long for one picture.
                '--enable-unsafe-swiftshader', '--disable-gpu-watchdog',
                // A GPU that stopped, also by the fault of another program, may draw again.
                '--disable-domain-blocking-for-3d-apis', '--disable-gpu-process-crash-limit',
                ...(process.env.VIZMATIC_BROWSER_ARGS ?? '').split(' ').filter(Boolean),
            ], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'], windowsHide: true })
            browser = new Chrome(child, directory)
            await browser.send('Browser.getVersion', {}, START_MS)
            return browser
        } catch (error) {
            if (browser) await browser.close()
            else await rm(directory, { recursive: true, force: true })
            throw error
        }
    }

    send<T = unknown>(method: string, params: object = {}, ms = 10_000): Promise<T> {
        if (this.failure) return Promise.reject(this.failure)
        if (this.closed) return Promise.reject(new Error('The GPU browser is closed'))
        const id = ++this.serial
        return new Promise<T>((resolve, reject) => {
            const timer = setTimeout(() => { this.calls.delete(id); reject(new Error(`GPU browser command timed out: ${method}`)) }, ms)
            this.calls.set(id, { resolve: value => resolve(value as T), reject, timer })
            this.input.write(`${JSON.stringify({ id, method, params })}\0`, error => {
                if (error) this.broke(error)
            })
        })
    }

    /** The pipe broke. A browser that ends says why, which is more than the pipe knows. */
    private broke(error: Error): void {
        const timer = setTimeout(() => this.fail(error), 1000)
        void this.exited.then(() => clearTimeout(timer))
    }

    private fail(error: Error): void {
        this.failure ??= error
        for (const call of this.calls.values()) { clearTimeout(call.timer); call.reject(error) }
        this.calls.clear()
        if (!this.closed) for (const onFailure of [...this.users]) onFailure(error)
    }

    close(): Promise<void> {
        if (this.closing) return this.closing
        // Closing the pipe terminates a browser launched with --remote-debugging-pipe.
        this.closed = true
        this.fail(new Error('The GPU browser is closed'))
        this.input.end()
        const timer = setTimeout(() => this.child.kill('SIGKILL'), 3000)
        this.closing = this.exited.finally(async () => {
            clearTimeout(timer)
            await rm(this.directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
        })
        return this.closing
    }
}

export async function findBrowser(): Promise<string> {
    const configured = process.env.VIZMATIC_BROWSER_EXECUTABLE_PATH
    const names = process.platform === 'win32' ? ['chrome.exe', 'msedge.exe', 'chromium.exe']
        : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable']
    const candidates = configured ? [configured] : [
        ...(process.env.PATH ?? '').split(delimiter).filter(Boolean).flatMap(directory => names.map(name => join(directory, name))),
        ...(process.platform === 'darwin' ? ['/Applications', join(homedir(), 'Applications')].flatMap(directory => [
            join(directory, 'Google Chrome.app/Contents/MacOS/Google Chrome'),
            join(directory, 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge'),
            join(directory, 'Chromium.app/Contents/MacOS/Chromium'),
        ]) : []),
        ...(process.platform === 'win32' ? [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA]
            .filter((directory): directory is string => !!directory).flatMap(directory => [
                join(directory, 'Google/Chrome/Application/chrome.exe'), join(directory, 'Microsoft/Edge/Application/msedge.exe'),
            ]) : []),
    ]
    for (const file of candidates) if (await access(file, constants.X_OK).then(() => true, () => false)) return file
    throw new Error('No Chrome, Edge, or Chromium executable was found. Set VIZMATIC_BROWSER_EXECUTABLE_PATH or use the CPU backend.')
}
