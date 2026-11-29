import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium, type Page } from 'playwright'
import { expect, it } from 'vitest'
import { galleryPage, type Gallery, type GalleryFilm } from '../src/narrated-gallery-page'

const film = (id: string, more: Partial<GalleryFilm> = {}): GalleryFilm => ({
    id, title: `Film ${id}`, description: '', category: '', folder: `videos/${id}`, length: 12, movie: `${id}.webm`, draft: false, version: `${id}1`,
    chapters: [{ title: 'One', time: 0 }, { title: 'Two', time: 4 }], captions: [{ from: 0.5, to: 2, text: 'The page is slow.' }], ...more,
})
const FILMS = [film('a'), film('b'), film('c', { failed: 'the check has 1 error' }), film('d'), film('e', { movie: undefined, length: 0, chapters: [], captions: [] })]

it.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('reviews films with the keys, and keeps each verdict and each note', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'vizmatic-gallery-'))
    const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=160x90:r=10:d=12', '-c:v', 'libvpx', '-b:v', '200k', '-g', '10', join(directory, 'movie.webm')], { encoding: 'utf8' })
    expect(made.status, made.stderr).toBe(0)
    const movie = await readFile(join(directory, 'movie.webm'))
    await rm(directory, { recursive: true, force: true })
    let gallery: Gallery = { id: 'one', title: 'Films', films: FILMS }
    const asked: string[] = []
    const server = createServer((request, response) => {
        asked.push(request.url!)
        if (!request.url!.endsWith('.webm')) return response.writeHead(200, { 'content-type': 'text/html' }).end(galleryPage(gallery))
        const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? ''), from = Number(range?.[1] ?? 0), to = range?.[2] ? Number(range[2]) : movie.length - 1
        return response.writeHead(range ? 206 : 200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(range ? { 'content-range': `bytes ${from}-${to}/${movie.length}` } : {}) }).end(movie.subarray(from, to + 1))
    })
    await new Promise<void>((done) => { server.listen(0, '127.0.0.1', done) })
    const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
    const browser = await chromium.launch({ headless: true })
    try {
        const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
        const errors: string[] = []
        const open = async (): Promise<Page> => {
            const page = await context.newPage()
            page.on('pageerror', (error) => errors.push(error.message))
            await page.goto(address)
            return page
        }
        const page = await open()
        const row = (id: string, at = page) => at.locator(`.row[data-id="${id}"]`)
        const chip = (name: string, at = page) => at.getByRole('group', { name: 'Filter' }).getByRole('button', { name })
        const opened = () => page.locator('.row[aria-current=true]').getAttribute('data-id')
        const kept = async () => JSON.parse(await page.evaluate("localStorage.getItem('vizmatic-gallery/one') || '{}'") as string) as Record<string, { verdict?: string; note?: string }>
        const paused = () => page.evaluate("document.querySelector('video').paused")
        const time = () => page.evaluate("document.querySelector('video').currentTime") as Promise<number>
        await page.waitForFunction("document.querySelector('video').readyState > 1")
        expect(await opened()).toBe('a')
        // Only the film that is open asks for its movie.
        expect([...new Set(asked.filter((url) => url.endsWith('.webm')))]).toEqual(['/a.webm'])

        // The space bar plays and stops, also after a click on the player, which plays it or stops it too.
        await page.keyboard.press('Space')
        await expect.poll(paused).toBe(false)
        await page.locator('video').click({ position: { x: 300, y: 100 } })
        await expect.poll(() => page.evaluate('document.activeElement.tagName')).toBe('BODY')
        await expect.poll(paused).toBe(true)
        await page.keyboard.press('Space')
        await expect.poll(paused).toBe(false)
        await page.keyboard.press('Space')
        await expect.poll(paused).toBe(true)
        // The player has the space bar itself when a person comes to it with the tab key.
        await page.locator('video').focus()
        // The events of the presses above come after their time.
        await page.waitForTimeout(250)
        await page.evaluate("window.events = []; for (const name of ['play', 'pause']) document.querySelector('video').addEventListener(name, () => window.events.push(name))")
        await page.keyboard.press('Space')
        await page.waitForTimeout(250)
        expect(await page.evaluate('window.events')).toEqual(['play'])
        await page.keyboard.press('Escape')
        await page.keyboard.press('Space')
        await expect.poll(() => page.evaluate('window.events')).toEqual(['play', 'pause'])
        // A chapter and the arrow keys move in the film, and the space bar still plays after a click on a chapter.
        await page.getByRole('button', { name: '0:04 Two' }).click()
        await expect.poll(time).toBe(4)
        expect(await page.locator('.jump[aria-current=true]').allTextContents()).toEqual(['0:04Two'])
        await page.keyboard.press('ArrowRight')
        await expect.poll(time).toBe(9)
        await page.keyboard.press('ArrowLeft')
        await page.keyboard.press('ArrowLeft')
        await expect.poll(time).toBe(0)
        await page.keyboard.press('Space')
        await expect.poll(paused).toBe(false)

        // The keys of the page are letters in a note. The first click after it opens its film.
        await page.keyboard.press('n')
        await page.keyboard.type('big text')
        await row('b').click()
        expect(await opened()).toBe('b')
        expect(await kept()).toEqual({ a: { note: 'big text' } })
        await row('a').click()
        expect(await page.locator('#note').inputValue()).toBe('big text')
        await row('b').click()

        // A verdict takes the film out of "To review", and the next film is the next one. A key that is held decides one time.
        await chip('To review').click()
        await page.keyboard.down('g')
        await page.keyboard.down('g')
        await page.keyboard.up('g')
        expect((await kept())['b']).toEqual({ verdict: 'good', version: 'b1' })
        expect(await opened()).toBe('b')
        await page.keyboard.press('ArrowDown')
        expect(await opened()).toBe('c')
        expect(await page.locator('.row').evaluateAll((rows) => rows.map((one) => (one as HTMLElement).dataset['id']))).toEqual(['a', 'c', 'd'])
        // The same key takes a verdict back, and the other key changes it.
        for (const [key, verdict] of [['b', 'bad'], ['g', 'good'], ['g', undefined], ['b', 'bad']] as const) {
            await page.keyboard.press(key)
            expect((await kept())['c']?.verdict).toBe(verdict)
        }
        // The movie of a film whose last build failed is an old one, and the page says so and why.
        expect(await page.locator('.inner .notice').textContent()).toBe('The last build failed: the check has 1 error. This is the movie of before.')
        expect(await row('c').locator('.marks').textContent()).toContain('failed')
        // A film with no movie has no verdict.
        await chip('All').click()
        await row('e').click()
        expect(await page.locator('.nomovie').textContent()).toBe('This film was not built.vizmatic narrated build videos/e')
        await page.keyboard.press('g')
        expect(Object.keys(await kept()).sort()).toEqual(['a', 'b', 'c'])

        // Two tabs: each one keeps what it decides and what the other one decided, and shows it.
        const other = await open()
        await row('d', other).click()
        await other.keyboard.press('b')
        await row('a').click()
        // What came into the browser and that this page did not hear of stays too.
        await page.evaluate("localStorage.setItem('vizmatic-gallery/one', JSON.stringify({ ...JSON.parse(localStorage.getItem('vizmatic-gallery/one')), z: { verdict: 'good' } }))")
        await page.keyboard.press('g')
        expect((await kept())['z']).toEqual({ verdict: 'good' })
        await expect.poll(async () => Object.entries(await kept()).map(([id, { verdict }]) => `${id} ${verdict}`).sort()).toEqual(['a good', 'b good', 'c bad', 'd bad', 'z good'])
        await expect.poll(() => row('d').locator('.marks').textContent()).toBe('bad')
        await expect.poll(() => row('a', other).locator('.marks').textContent()).toBe('goodnote')
        await other.close()

        // A movie that changed after its verdict is one to review again.
        gallery = { ...gallery, films: FILMS.map((one) => (one.id === 'b' ? { ...one, version: 'b2' } : one)) }
        await page.reload()
        expect(await chip('To review').locator('.num').textContent()).toBe('1')
        await chip('Changed since the verdict').click()
        await row('b').click()
        expect(await page.locator('#stale').isVisible()).toBe(true)
        const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()])
        expect(JSON.parse(await readFile(await download.path(), 'utf8'))).toEqual({ gallery: 'Films', films: [
            { id: 'a', title: 'Film a', verdict: 'good', note: 'big text' }, { id: 'b', title: 'Film b', verdict: 'good', movieChanged: true },
            { id: 'c', title: 'Film c', verdict: 'bad' }, { id: 'd', title: 'Film d', verdict: 'bad' },
        ] })
        await page.keyboard.press('g')
        expect(await page.locator('#stale').isVisible()).toBe(false)
        expect(await chip('To review').isVisible()).toBe(false)
        // Another folder of films has verdicts of its own.
        gallery = { ...gallery, id: 'two' }
        await page.reload()
        expect(await chip('To review').locator('.num').textContent()).toBe('4')
        expect(errors).toEqual([])
    } finally {
        await browser.close()
        server.closeAllConnections()
        await new Promise((done) => { server.close(done) })
    }
}, 60_000)
