import { createServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { readFile } from 'node:fs/promises'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { checkFilm, compileFilm, dynamic, eventLog, film, fontFor, narrated, parseFont, registerFont, sceneKit, text, textWidth, type FilmOptions, type OwnFont, type TextOptions } from '../src/stage'

const file = (name: string) => new URL(`./fixtures/fonts/${name}`, import.meta.url)
const bytes = async (name: string) => { const data = await readFile(file(name)); return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer }
/** A name that `registerFont` did not give back. The types refuse it, and a film that is not type-checked can have it. */
const named = (name: string) => name as OwnFont
/** The width of the A of a font at 100 pixels. It tells which file a text got: 70 for square.ttf, and 30 for operators.otf. */
async function widthOf(font: OwnFont, options: TextOptions = {}, filmOptions: FilmOptions = {}): Promise<number> {
    let width = 0
    await compileFilm(film(filmOptions, () => { width = Math.round(text('A', { size: 100, font, ...options }).chars[0]!.bounds().width) }))
    return width
}

const u16 = (...values: number[]) => new Uint8Array(values.flatMap((value) => [(value >> 8) & 255, value & 255]))
const join = (...parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0)); let at = 0; for (const part of parts) { out.set(part, at); at += part.length } return out }
const tag = (name: string) => Uint8Array.from(name, (char) => char.charCodeAt(0))

/** square.ttf with other tables. Its glyph 1 is A, and its glyph 2 is B. */
async function squareWith(change: (tables: Map<string, Uint8Array>) => Record<string, Uint8Array>): Promise<ArrayBuffer> {
    const source = await bytes('square.ttf'), view = new DataView(source), tables = new Map<string, Uint8Array>()
    for (let i = 0; i < view.getUint16(4); i++) {
        const at = 12 + i * 16
        tables.set(String.fromCharCode(...new Uint8Array(source, at, 4)), new Uint8Array(source, view.getUint32(at + 8), view.getUint32(at + 12)).slice())
    }
    for (const [name, table] of Object.entries(change(tables))) tables.set(name, table)
    const records = [join(u16(1, 0, tables.size, 0, 0, 0))], bodies: Uint8Array[] = []
    let offset = 12 + tables.size * 16
    for (const [name, body] of tables) {
        records.push(tag(name), u16(0, 0, offset >> 16, offset, body.length >> 16, body.length))
        bodies.push(body, new Uint8Array(-body.length & 3))
        offset += body.length + (-body.length & 3)
    }
    return join(...records, ...bodies).buffer
}

/** A GPOS table with one feature, whose lookup has one subtable: that A and B are 80 units nearer, or the one that is given. */
const gpos = (feature: string, subtable = u16(1, 12, 4, 0, 1, 18, 1, 1, 1, 1, 2, -80)) => {
    const features = join(u16(1), tag(feature), u16(8), u16(0, 1, 0))
    return join(u16(1, 0, 10, 10, 10 + features.length), features, u16(1, 4), u16(2, 0, 1, 8), subtable)
}
/** A kern table with the pair A B. */
const kern = (value: number, coverage = 1) => u16(0, 1, 0, 20, coverage, 1, 6, 0, 0, 1, 2, value)
/** A character table of format 4. Each segment gives its first character the glyph 1. */
const characters = (platform: number, encoding: number, ...segments: [start: number, end: number][]) => {
    const all = [...segments, [0xffff, 0xffff]], count = all.length
    return join(u16(0, 1, platform, encoding, 0, 12), u16(4, 16 + count * 8, 0, count * 2, 0, 0, 0),
        u16(...all.map(([, end]) => end!)), u16(0), u16(...all.map(([start]) => start!)), u16(...all.map(([start]) => 1 - start!)), u16(...all.map(() => 0)))
}
const pairOf = (data: ArrayBuffer) => { const font = parseFont(data); return font.kern(font.glyphFor(65), font.glyphFor(66)) }

describe('fonts of a film', () => {
    afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

    it.each(['operators', 'cid'])('reads the Type 2 operators of %s.otf as fontTools does', async (name) => {
        const font = parseFont(await bytes(`${name}.otf`))
        const expected = JSON.parse(await readFile(file(`${name}.json`), 'utf8')) as Record<string, { advance: number; contours: number[][] }>
        for (const [name, { advance, contours }] of Object.entries(expected)) {
            const glyph = font.glyphFor(name.codePointAt(0)!)
            expect(font.advance(glyph), name).toBe(advance)
            const read = font.outline(glyph)!.contours
            expect(read.length, name).toBe(contours.length)
            read.forEach((contour, i) => contours[i]!.forEach((value, at) => expect(contour[at], `${name} ${at}`).toBeCloseTo(value, 6)))
            // Each contour is closed, as a ring of cubics.
            for (const contour of read) { expect((contour.length - 2) % 6).toBe(0); expect(contour.slice(0, 2)).toEqual(contour.slice(-2)) }
        }
    })

    it('gives a registered font to a text, to a measure, to a film and to its kit, and takes the rest from the library', async () => {
        const square = registerFont('square', file('square.ttf'))
        const operators = registerFont('operators', { 400: await bytes('operators.otf'), 700: file('square.ttf') })
        let seen: Record<string, unknown> = {}
        await compileFilm(film({ font: square }, (s) => {
            const plain = s.add(text('AB', { size: 100 })), bold = text('AB', { size: 100, font: operators, weight: 700 }), other = text('AB', { size: 100, font: operators })
            const far = text('é', { size: 100 })
            seen = { font: plain.font, width: plain.chars[0]!.bounds().width, bold: bold.chars[0]!.bounds().width, other: Math.round(other.chars[0]!.bounds().width), kit: sceneKit().font, measure: textWidth('AA', 100, { font: square }), fallback: far.chars[0]!.bounds().width, serif: text('é', { size: 100, font: 'text-serif' }).chars[0]!.bounds().width, missing: far.chars[0]!.data['missingGlyph'] }
        }))
        expect(seen).toMatchObject({ font: 'square', width: 70, bold: 70, other: 30, kit: 'square', measure: 102, fallback: seen['serif'], missing: undefined })
    })

    it('takes a registered font for a narrated film', async () => {
        const square = registerFont('square', file('square.ttf'))
        const timing = { lead: 1, gap: 0.4, scenes: [{ id: 'one', beats: [{ say: 'A.', duration: 1, words: [{ text: 'A.', start: 0.1, end: 0.5 }] }] }] }
        let font = ''
        await compileFilm(narrated({ title: 'A', font: square, intro: false, timing, scenes: { one: (s) => { font = s.add(text('A')).font } } }))
        expect(font).toBe('square')
    })

    it('takes the other bold for a bold that a family does not have, and its own italic', async () => {
        const regular = file('operators.otf'), square = file('square.ttf')
        const bold = registerFont('bold', { 400: regular, 700: square }), semibold = registerFont('semibold', { 400: regular, 600: square }), slanted = registerFont('slanted', { 400: regular, italic: square })
        expect([await widthOf(bold), await widthOf(bold, { weight: 600 }), await widthOf(semibold, { weight: 700 })]).toEqual([30, 70, 70])
        expect([await widthOf(slanted), await widthOf(slanted, { weight: 700 }), await widthOf(slanted, { italic: true }), await widthOf(bold, { italic: true })]).toEqual([30, 30, 70, 30])
    })

    it('puts the middle of the capitals on the place of a text, whatever the ascent of the font', async () => {
        const tall = registerFont('tall', await squareWith((tables) => { const hhea = tables.get('hhea')!.slice(); hhea.set(u16(2000), 4); return { hhea } }))
        let middle = NaN
        await compileFilm(film(() => { const box = text('H', { size: 100, font: tall }).at(0, 40).bounds(); middle = box.y + box.height / 2 }))
        expect(middle).toBeCloseTo(40, 6)
    })

    it('takes the pairs of GPOS, and those of the kern table in a font whose GPOS has none', async () => {
        expect(pairOf(await squareWith(() => ({ kern: kern(-50) })))).toBe(-50)
        expect(pairOf(await squareWith(() => ({ kern: kern(-50), GPOS: gpos('kern') })))).toBe(-80)
        expect(pairOf(await squareWith(() => ({ kern: kern(-50), GPOS: gpos('mark') })))).toBe(-50)
        // A minimum, and pairs of a vertical text, are not kerning.
        expect(pairOf(await squareWith(() => ({ kern: kern(-50, 3) })))).toBe(0)
        expect(pairOf(await squareWith(() => ({ kern: kern(-50, 0) })))).toBe(0)
    })

    it('reads the signs of a symbol font from its keys', async () => {
        const font = parseFont(await squareWith(() => ({ cmap: characters(3, 0, [0xf041, 0xf041], [0xf141, 0xf141]) })))
        expect([font.glyphFor(0xf041), font.glyphFor(65), font.glyphFor(66), font.glyphFor(0x141)]).toEqual([1, 1, 0, 0])
        expect(parseFont(await squareWith(() => ({ cmap: characters(3, 1, [0xf041, 0xf041]) }))).glyphFor(65)).toBe(0)
    })

    it('says what is wrong with a font, and what to do', async () => {
        const build = (make: () => void) => compileFilm(film((s) => { make(); s.wait(1) }))
        await expect(build(() => text('A', { font: named('poster') }))).rejects.toThrow(`Unknown font "poster". The fonts are: sans, serif, text-serif, mono, noto`)
        await expect(build(() => text('A', { font: named('toString') }))).rejects.toThrow('Unknown font "toString"')
        await expect(compileFilm(film({ font: named('poster') }, (s) => { s.wait(1) }))).rejects.toThrow('film: font is')
        expect(() => registerFont('sans', file('square.ttf'))).toThrow("'sans' is a font of the library")
        expect(() => registerFont('my font', file('square.ttf'))).toThrow('Give letters, digits')
        expect(() => registerFont('poster', { 700: file('square.ttf') } as never)).toThrow('needs a file')
        // @ts-expect-error A 900 is not a weight of a text.
        expect(() => registerFont('poster', { 400: file('square.ttf'), 900: file('square.ttf') })).toThrow('has the key "900"')
        // @ts-expect-error The types know the fonts of the library.
        await expect(build(() => text('A', { font: 'text_serif' }))).rejects.toThrow('Unknown font "text_serif"')
        const gone = registerFont('gone', file('gone.ttf'))
        await expect(build(() => text('A', { font: gone }))).rejects.toThrow("The font 'gone' cannot be loaded")
        const zip = registerFont('zip', new Uint8Array([0x77, 0x4f, 0x46, 0x32, 0, 0, 0, 0, 0, 0, 0, 0]))
        await expect(build(() => text('A', { font: zip }))).rejects.toThrow("The font 'zip' cannot be read: Stage text needs a TrueType (.ttf) or OpenType (.otf) font, and this is a WOFF2 file")
        await expect(squareWith(() => ({ CFF2: u16(0) })).then(parseFont)).rejects.toThrow('CFF2 outlines, which belong to a variable font')
        await expect(squareWith(() => ({ cmap: u16(0, 1, 1, 0, 0, 12, 0, 262, 0) })).then(parseFont)).rejects.toThrow('no table of Unicode characters')
        const operators = parseFont(await bytes('operators.otf'))
        expect(() => operators.outline(operators.glyphFor(0x100))).toThrow('made of the parts of two other glyphs')
        const late = film((s) => { s.add(dynamic((t) => text('A', { font: t > 0.6 ? registerFont('drawn', file('square.ttf')) : 'sans' }))); s.wait(1) })
        await expect(compileFilm(late)).rejects.toThrow("the film asks for 'drawn' while it draws a frame. Call registerFont at the top of the film file")
    })

    it('stops for a font that asks for endless work', async () => {
        const operators = parseFont(await bytes('operators.otf'))
        expect(() => operators.outline(operators.glyphFor(0x101))).toThrow('the program of the glyph does not end')
        await expect(squareWith(() => ({ cmap: characters(3, 1, ...Array.from({ length: 100 }, (): [number, number] => [0, 0xfffe])) })).then(parseFont)).rejects.toThrow('table of characters has parts that overlap')
        // Each of the first six glyphs is twelve times the next one.
        const nested = await squareWith((tables) => {
            const long = tables.get('head')!.slice(), square = tables.get('glyf')!, parts: Uint8Array[] = [], loca = [0]
            long.set(u16(1), 50)
            const head = long, end = new DataView(tables.get('loca')!.buffer).getUint16(2) * 2
            for (let glyph = 0; glyph < 7; glyph++) {
                const part = glyph < 6 ? join(u16(0xffff, 0, 0, 0, 0), ...Array.from({ length: 12 }, (_, i) => u16(i < 11 ? 0x22 : 2, glyph + 1, 0))) : square.slice(0, end)
                parts.push(part)
                loca.push(loca[glyph]! + part.length)
            }
            return { head, glyf: join(...parts), loca: join(...loca.map((at) => u16(at >> 16, at))) }
        })
        expect(() => parseFont(nested).outline(0)).toThrow('it has more than 100000 points')
        // The kerning of such a font is lost, and the font is read.
        const classes = join(u16(2, 22, 4, 0, 28, 28, 1, 1), new Uint8Array(6), u16(1, 1, 1), u16(2, 20_000), join(...Array.from({ length: 20_000 }, () => u16(0, 0xffff, 0))))
        expect(pairOf(await squareWith(() => ({ GPOS: gpos('kern', classes) })))).toBe(0)
        const endless = join(u16(0, 0xffff), u16(0, 0, 1, 60_000, 0, 0, 0), new Uint8Array(360_000))
        expect(pairOf(await squareWith(() => ({ kern: endless })))).toBe(0)
        // It takes part of a second with the limits, and 18 seconds and more with one of them away.
    }, 10_000)

    it('reads a file again after an error, and takes the same bytes for the same font', async () => {
        const broken = new Uint8Array(await bytes('square.ttf')), good = broken.slice()
        broken.fill(0)
        const again = registerFont('again', broken)
        await expect(widthOf(again)).rejects.toThrow("The font 'again' cannot be read")
        broken.set(good)
        registerFont('again', broken)
        expect(await widthOf(again)).toBe(70)
        // A film that reads its font in its callback has other bytes each time that it compiles.
        let inside = 0
        await compileFilm(film(() => { inside = Math.round(text('A', { size: 100, font: registerFont('inside', good.slice()) }).chars[0]!.bounds().width) }))
        expect(inside).toBe(70)
        expect(await widthOf(registerFont('toString', good))).toBe(70)
    })

    it('reads another file when a name is registered again, and measures an object in it', async () => {
        const width = (name: OwnFont) => widthOf(name)
        const pitch = async (font: OwnFont) => { let out = 0; await compileFilm(film(() => { out = eventLog([{ id: 1, name: 'A', detail: 'A', state: 'stored' }], { font, size: 30 }).pitch })); return out }
        const swap = registerFont('swap', await squareWith(() => ({})))
        expect(await width(swap)).toBe(70)
        const before = await pitch(swap)
        const large = await squareWith((tables) => { const head = tables.get('head')!.slice(); head.set(u16(250), 18); return { head } })
        registerFont('swap', large)
        expect(await width(swap)).toBe(280)
        expect(await pitch(swap)).toBe(await pitch(registerFont('fresh', large)))
        expect(await pitch(swap)).toBeGreaterThan(before)
    })

    it('reads the characters beside a table of variation selectors, draws a box for a lost one, and stops for a font that is not complete', async () => {
        // `square.ttf` with a (0, 5) table of format 14 before its own.
        const source = new DataView(await bytes('square.ttf'))
        const selectors = await squareWith((tables) => {
            const own = tables.get('cmap')!, at = new DataView(own.buffer).getUint32(8)
            return { cmap: join(u16(0, 2, 0, 5, 0, 20, 3, 1, 0, 30), u16(14, 0, 10, 0, 0), own.slice(at)) }
        })
        expect(parseFont(selectors).glyphFor(65)).toBe(parseFont(source.buffer as ArrayBuffer).glyphFor(65))
        // A font whose glyph 0 draws nothing. No font has the last character of a private area.
        const empty = registerFont('empty', await squareWith((tables) => { const loca = tables.get('loca')!.slice(); loca.set(loca.slice(2, 4), 0); return { loca } }))
        const lost = film((s) => { s.add(text('A\u{10FFFD}', { size: 100, font: empty })); s.wait(2) })
        expect((await checkFilm(lost)).diagnostics.map((found) => found.code)).toContain('film.missing_glyph')
        expect(await squareWith((tables) => { const head = tables.get('head')!.slice(); head.set(u16(0), 18); return { head } }).then(parseFont).catch((error: Error) => error.message)).toContain('0 units for one em')
        const cut = registerFont('cut', await squareWith((tables) => ({ glyf: tables.get('glyf')!.slice(0, 12) })))
        await expect(compileFilm(film((s) => { s.add(text('AB', { font: cut })) }))).rejects.toThrow("'cut' cannot be read")
    })

    describe('at an address', () => {
        const held: ServerResponse[] = []
        const server = createServer((request, response) => {
            const send = (name: string) => void bytes(name).then((data) => response.end(new Uint8Array(data)))
            if (request.url === '/operators.otf') send('operators.otf')
            else if (request.url === '/late.otf') held.push(response)
            else if (request.url === '/slow.ttf') response.writeHead(200, { 'Content-Type': 'font/ttf' }).write('a part')
            else if (request.url === '/large.ttf') { for (let i = 0; i < 65; i++) response.write(new Uint8Array(1024 * 1024)); response.end() }
            else if (request.url === '/why.ttf') response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Move the font')
            else response.writeHead(200, { 'Content-Type': 'text/html' }).end('<html>')
        })
        let base = ''
        beforeAll(async () => { await new Promise<void>((done) => server.listen(0, '127.0.0.1', done)); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}` })
        afterAll(() => { server.closeAllConnections(); server.close() })

        it('reads a font from the network, and not in a film or an environment that is offline', async () => {
            const net = registerFont('net', `${base}/operators.otf`)
            for (const variable of ['VIZMATIC_OFFLINE', 'VIZMATIC_DISABLE_NETWORK']) {
                vi.stubEnv(variable, '1')
                await expect(widthOf(net)).rejects.toThrow(`The font 'net' cannot be loaded: ${base}/operators.otf is on the network, and the environment is offline`)
                vi.unstubAllEnvs()
            }
            await expect(widthOf(net, {}, { imageNetwork: 'deny' })).rejects.toThrow(`${base}/operators.otf is on the network, and the film has imageNetwork: 'deny'`)
            await expect(compileFilm(film((s) => { s.add(text('A', { font: net })) }), { imageNetwork: 'deny' })).rejects.toThrow("imageNetwork: 'deny'")
            expect(await widthOf(net)).toBe(30)
        })

        it('stops for an address that gives no font, and names it', async () => {
            const limit = vi.spyOn(AbortSignal, 'timeout').mockImplementation((time) => { const control = new AbortController(); setTimeout(() => control.abort(new DOMException('late', 'TimeoutError')), time / 100); return control.signal })
            await expect(widthOf(registerFont('slow', `${base}/slow.ttf`))).rejects.toThrow(`The font 'slow' cannot be loaded: ${base}/slow.ttf: it did not arrive in 10 seconds`)
            expect(limit).toHaveBeenCalledWith(10_000)
            limit.mockRestore()
            await expect(widthOf(registerFont('large', `${base}/large.ttf`))).rejects.toThrow(`${base}/large.ttf: the file is larger than 64 MB`)
            await expect(widthOf(registerFont('why', `${base}/why.ttf`))).rejects.toThrow('gave HTTP 404, text/plain. Move the font')
            await expect(widthOf(registerFont('page', `${base}/page.ttf`))).rejects.toThrow('gave HTTP 200, text/html')
        })

        it('keeps the last registration when an older file arrives after it', async () => {
            const late = registerFont('late', `${base}/late.otf`)
            let first: Promise<unknown> | undefined
            try { fontFor(late) } catch (error) { first = (error as { promise: Promise<unknown> }).promise }
            await expect.poll(() => held.length).toBe(1)
            registerFont('late', file('square.ttf'))
            expect(await widthOf(late)).toBe(70)
            held[0]!.end(new Uint8Array(await bytes('operators.otf')))
            await first
            expect(await widthOf(late)).toBe(70)
        })
    })

    it('gives the page of a GPU export each font by its name, and no address', async () => {
        const compiled = await compileFilm(film((s) => { s.wait(1) }))
        registerFont('poster', { 400: file('square.ttf'), italic: await bytes('operators.otf') })
        const own = await compileFilm(film((s) => { s.wait(1) }))
        expect(new Uint8Array(await own.fontFile('poster/400'))).toEqual(new Uint8Array(await bytes('square.ttf')))
        expect(new Uint8Array(await own.fontFile('poster/italic'))).toEqual(new Uint8Array(await bytes('operators.otf')))
        await expect(own.fontFile('poster/700')).rejects.toThrow('did not register')
        // A film has the fonts of the time when it was compiled.
        await expect(compiled.fontFile('poster/400')).rejects.toThrow('did not register')

        // The module state of a page.
        vi.resetModules()
        const page = await import('../src/stage/font'), asked: string[] = []
        page.readFontsWith(async (font) => { asked.push(font); return own.fontFile(font) })
        const poster = page.registerFont('poster', { 400: 'http://127.0.0.1:1/assets/fonts/Inter-Bold.ttf', italic: new URL('http://127.0.0.1:1/none.ttf') })
        await page.loadOwnFonts()
        expect(asked.sort()).toEqual(['poster/400', 'poster/italic'])
        expect(page.fontFor(poster).advance(1)).toBe(510)
        page.registerFont('other', 'http://127.0.0.1:1/other.ttf')
        await expect(page.loadOwnFonts()).rejects.toThrow("The font 'other' cannot be loaded")
    })
})
