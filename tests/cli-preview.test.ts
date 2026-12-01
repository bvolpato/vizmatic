import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'fs/promises'
import { request } from 'http'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import { startPreview, type PreviewHandle } from '../src/stage/preview/server'

const handles: PreviewHandle[] = []
const tempDirs: string[] = []

afterEach(async () => {
    await Promise.all(handles.splice(0).map((handle) => handle.close()))
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const source = (title: string) => `import { film, text, write } from 'vizmatic/stage'
export default film({ title: ${JSON.stringify(title)} }, (s) => {
    s.play(write(s.add(text('Hello', { size: 64 }))))
})
`

function nextEvent(url: string, name: string, timeout = 20_000): Promise<{ data: unknown; close: () => void }> {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${name}`)), timeout)
        const req = request(`${url}events`, (response) => {
            let buffer = ''
            response.on('data', (chunk) => {
                buffer += chunk
                const match = new RegExp(`event: ${name}\\ndata: (.*)\\n\\n`).exec(buffer)
                if (match) {
                    clearTimeout(timer)
                    resolve({ data: JSON.parse(match[1]!), close: () => req.destroy() })
                }
            })
        })
        req.on('error', () => {})
        req.end()
    })
}

describe('vizmatic preview', () => {
    it('serves the page, engine, and film, and pushes rebuilds and build errors', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-preview-'))
        tempDirs.push(directory)
        const file = join(directory, 'intro.ts')
        await writeFile(file, source('First'))
        const preview = await startPreview({ file, port: 0 })
        handles.push(preview)
        expect(preview.port).not.toBe(4173)

        const page = await fetch(preview.url)
        expect(page.status).toBe(200)
        expect(await page.text()).toContain('intro.ts')
        const engine = await fetch(`${preview.url}stage/stage.js`)
        expect(engine.headers.get('content-type')).toContain('text/javascript')
        const font = await fetch(`${preview.url}stage/assets/fonts/Inter-Regular.ttf`)
        expect(font.status).toBe(200)
        const film = await (await fetch(`${preview.url}film.js`)).text()
        expect(film).toContain('First')
        // Films import the page's engine, because the engine's clock is module state.
        expect(film).toContain('/stage/stage.js')

        const first = await nextEvent(preview.url, 'build')
        const version = (first.data as { version: number }).version
        first.close()

        const rebuilt = new Promise<void>((resolve, reject) => {
            const timer = setTimeout(() => reject(new Error('The film did not rebuild.')), 20_000)
            const poll = async () => {
                const body = await (await fetch(`${preview.url}film.js`)).text()
                if (body.includes('Second')) {
                    clearTimeout(timer)
                    resolve()
                } else setTimeout(() => void poll(), 50)
            }
            void poll()
        })
        await writeFile(file, source('Second'))
        await rebuilt
        expect(version).toBeGreaterThan(0)

        await writeFile(file, 'export default film((')
        const failure = await new Promise<{ message: string }>((resolve, reject) => {
            const started = Date.now()
            const poll = async () => {
                try {
                    const event = await nextEvent(preview.url, 'build-error', 1_000)
                    event.close()
                    resolve(event.data as { message: string })
                } catch {
                    if (Date.now() - started > 20_000) reject(new Error('No build error arrived.'))
                    else void poll()
                }
            }
            void poll()
        })
        expect(failure.message).toContain('intro.ts')
    }, 60_000)

    it('serves the fonts and the pictures beside the film, and no other file', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-preview-'))
        tempDirs.push(directory)
        await mkdir(join(directory, 'film', 'fonts'), { recursive: true })
        await copyFile(join(__dirname, 'fixtures', 'fonts', 'square.ttf'), join(directory, 'film', 'fonts', 'square.ttf'))
        await copyFile(join(__dirname, 'fixtures', 'fonts', 'square.ttf'), join(directory, 'outside.ttf'))
        await writeFile(join(directory, 'film', 'secret.txt'), 'secret')
        const file = join(directory, 'film', 'intro.ts')
        await writeFile(file, `#!/usr/bin/env node
import { film, registerFont, text } from 'vizmatic/stage'
const square = registerFont('square', new URL('./fonts/square.ttf', import.meta.url))
export default film((s) => { s.add(text('A', { font: square })); s.add(text("new URL('./a.png', import.meta.url)")); s.wait(1) })
`)
        const preview = await startPreview({ file, port: 0 })
        handles.push(preview)
        const film = await (await fetch(`${preview.url}film.js`)).text()
        // The module gets its own address, and a string of it stays as it is.
        const address = /location\.origin \+ "([^"]+)"/.exec(film)![1]!
        expect(film).toContain("new URL('./a.png', import.meta.url)")
        expect(film).toMatch(/new URL\("\.\/fonts\/square\.ttf", __vizmatic_module_url\w*\)/)
        const base = new URL(address, preview.url)
        const get = async (path: string) => fetch(new URL(path, base))
        const font = await get('./fonts/square.ttf')
        expect(font.status).toBe(200)
        expect(font.headers.get('content-type')).toBe('font/ttf')
        expect(new Uint8Array(await font.arrayBuffer())).toEqual(new Uint8Array(await readFile(join(directory, 'film', 'fonts', 'square.ttf'))))
        for (const name of ['film/dot.png', 'outside.png']) await writeFile(join(directory, name), 'dot')
        const dot = await get('./dot.png')
        expect([dot.status, dot.headers.get('content-type'), await dot.text()]).toEqual([200, 'image/png', 'dot'])
        expect(await (await get('../outside.png')).text()).toBe(`The preview serves a picture from the folder of the film, or from a folder in it. Move this picture there: ${join(await realpath(directory), 'outside.png')}`)
        // A link counts as the file at its end.
        await writeFile(join(directory, 'outside.txt'), 'outside')
        for (const [from, to] of [['outside.png', 'out.png'], ['outside.txt', 'text.png'], ['film/secret.txt', 'secret.png'], ['film/secret.txt', 'secret.ttf'], ['film/dot.png', 'in.png']] as const) await symlink(join(directory, from), join(directory, 'film', to))
        await symlink(directory, join(directory, 'film', 'up'))
        expect(await (await get('./in.png')).text()).toBe('dot')
        // A linked folder of fonts is served, and only its fonts.
        const linked = await get('./up/outside.ttf')
        expect([linked.status, linked.headers.get('content-type')]).toEqual([200, 'font/ttf'])
        for (const path of ['./out.png', './text.png', './secret.png', './secret.ttf', './up/outside.png', './up/outside.txt']) expect((await get(path)).status, path).toBe(404)
        for (const path of ['./secret.txt', './intro.ts', '../outside.ttf', './fonts/none.ttf', './fonts/%2e%2e/%2e%2e/outside.ttf', './fonts/..%2f..%2foutside.ttf']) expect((await get(path)).status, path).toBe(404)
        expect(await (await get('../outside.ttf')).text()).toBe(`The preview serves a font from the folder of the film, or from a folder in it. Move this font there: ${join(await realpath(directory), 'outside.ttf')}`)
        // A font that was not there, and then an edit of the font builds the film again, at an address that the page has not read.
        const next = nextEvent(preview.url, 'build')
        const first = await next
        first.close()
        let last = address
        for (const name of ['none.ttf', 'square.ttf']) {
            await copyFile(join(__dirname, 'fixtures', 'fonts', 'square.ttf'), join(directory, 'film', 'fonts', name))
            const before = last
            await expect.poll(async () => (last = /location\.origin \+ "([^"]+)"/.exec(await (await fetch(`${preview.url}film.js`)).text())![1]!), { timeout: 10_000 }).not.toBe(before)
        }
    }, 30_000)

    it('runs the example of a far world, and gives it its pictures', async () => {
        const preview = await startPreview({ file: 'catalog/examples/farWorld.ts', port: 0 })
        handles.push(preview)
        const response = await fetch(`${preview.url}film.js`), film = await response.text()
        expect(response.status, film.slice(0, 300)).toBe(200)
        const base = new URL(/location\.origin \+ "([^"]+farWorld\.ts)"/.exec(film)![1]!, preview.url)
        for (const name of ['sky', 'hills', 'wood']) {
            const picture = await fetch(new URL(`./plates/${name}-dawn.png`, base))
            expect([picture.status, picture.headers.get('content-type')]).toEqual([200, 'image/png'])
            expect((await readFile(`catalog/examples/plates/${name}-dawn.png`)).equals(Buffer.from(await picture.arrayBuffer()))).toBe(true)
        }
    }, 30_000)

    it('names the place of an error on the line that has the address of the module', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-preview-'))
        tempDirs.push(directory)
        const file = join(directory, 'intro.ts')
        await writeFile(file, `import './none'; export const at = new URL('./a', import.meta.url)\n`)
        const lines: string[] = []
        handles.push(await startPreview({ file, port: 0, log: (line) => lines.push(line) }))
        expect(lines.join('\n')).toContain('intro.ts:1:8: Could not resolve "./none"')
        expect(lines.join('\n')).not.toContain('location.origin')
    })

    it('rejects requests that do not address this machine', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'vizmatic-preview-'))
        tempDirs.push(directory)
        const file = join(directory, 'intro.ts')
        await writeFile(file, source('Host'))
        const preview = await startPreview({ file, port: 0 })
        handles.push(preview)
        const status = await new Promise<number>((resolve, reject) => {
            const req = request({ host: '127.0.0.1', port: preview.port, path: '/', headers: { Host: 'attacker.example' } }, (response) => {
                response.resume()
                resolve(response.statusCode ?? 0)
            })
            req.on('error', reject)
            req.end()
        })
        expect(status).toBe(403)
    }, 30_000)

    it('explains a missing file', async () => {
        await expect(startPreview({ file: join(tmpdir(), 'no-such-film.ts') })).rejects.toThrow('Film file not found')
    })
})
