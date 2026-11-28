import { readFile } from 'node:fs/promises'
import { describe, expect, it } from 'vitest'
import { boxOf, checkFilm, circle, circlePath, compileFilm, dipPen, film, glyphPath, group, handwriting, parseFont, pathBounds, recolor, rectPath, ring, seq, text, write, type CompiledFilm, type Handwriting, type LoadedFont, type Path, type PathOp } from '../src/stage'
import { signedArea } from '../src/stage/geometry'
import { penWay, slantOf } from '../src/stage/penmanship'
import type { PenStroke } from '../src/stage/centerline'

/** The area of the union of the rings, from a grid: the rings of ink overlap. */
function covered(path: Path, step = 2): { count: number; has: (x: number, y: number) => boolean } {
    const polygons = path.map(({ p }) => { const out: number[] = []; for (let i = 0; i + 1 < p.length; i += 2) if (i % 6 === 0) out.push(p[i]!, p[i + 1]!); return out })
    const has = (x: number, y: number) => {
        let winding = 0
        for (const g of polygons) for (let i = 0; i < g.length; i += 2) {
            const j = (i + 2) % g.length, ya = g[i + 1]!, yb = g[j + 1]!
            if ((ya <= y) !== (yb <= y) && g[i]! + (y - ya) / (yb - ya) * (g[j]! - g[i]!) > x) winding += yb > ya ? 1 : -1
        }
        return winding !== 0
    }
    const box = pathBounds(path)
    let count = 0
    if (box) for (let y = box.y + step / 2; y < box.y + box.height; y += step) for (let x = box.x + step / 2; x < box.x + box.width; x += step) if (has(x, y)) count++
    return { count, has }
}

const make = async (build: () => Handwriting): Promise<Handwriting> => {
    let made: Handwriting | undefined
    await compileFilm(film((s) => { made = build(); s.wait(1) }))
    return made!
}

const fontOf = async (file: string): Promise<LoadedFont> => {
    const bytes = await readFile(`assets/fonts/${file}.ttf`)
    return parseFont(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)
}

/** How a letter is written: for each stroke, where it starts, the way that it goes first, and where it ends. */
const written = (font: LoadedFont, char: string, slant: number): string => {
    const path = glyphPath(font, font.glyphFor(char.codePointAt(0)!), 200), box = pathBounds(path)!
    const third = (u: number, names: string) => names[u < 0.36 ? 0 : u > 0.64 ? 2 : 1]!
    const zone = ([x, y]: PenStroke[number]) => third((y - box.y) / box.height, 'tmb') + third((x - box.x) / box.width, 'lmr')
    return penWay(path, 200, char, slant).strokes.map((stroke) => {
        const a = stroke[0]!, b = stroke[Math.min(stroke.length - 1, Math.round(stroke.length * 0.3))]!, dx = b[0] - a[0], dy = b[1] - a[1]
        if (Math.hypot(dx, dy) < 6) return `${third((a[1] - box.y) / box.height, 'tmb')}.`
        return zone(a) + (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? '>' : '<') : dy > 0 ? 'v' : '^') + zone(stroke.at(-1)!)
    }).join(' ')
}

describe('the way of a pen through a shape', () => {
    it('finds one line through a bar, with the half width of the bar', () => {
        const { strokes } = penWay(rectPath(10, 20, 200, 16), 200)
        expect(strokes).toHaveLength(1)
        const points = strokes[0]!
        for (const [, y, r] of points.slice(6, -6)) { expect(Math.abs(y - 28)).toBeLessThan(1); expect(Math.abs(r - 8)).toBeLessThan(0.5) }
        expect(points[0]![0]).toBeLessThan(points.at(-1)![0])
        expect(points[0]![0]).toBeLessThan(24)
        expect(points.at(-1)![0]).toBeGreaterThan(196)
    })

    it('goes around a ring against the clock, and draws a dot that is apart after the body', () => {
        const circle = (x: number, y: number, r: number, back = false) => { const n = 24, out: number[] = []; for (let i = 0; i <= n; i++) { const a = (back ? -1 : 1) * i / n * Math.PI * 2, p = [x + Math.cos(a) * r, y + Math.sin(a) * r] as const; if (i === 0) out.push(...p); else { const px = out.at(-2)!, py = out.at(-1)!; out.push(px + (p[0] - px) / 3, py + (p[1] - py) / 3, px + (p[0] - px) * 2 / 3, py + (p[1] - py) * 2 / 3, ...p) } } return ring(new Float64Array(out), true) }
        const around = penWay([circle(100, 100, 50), circle(100, 100, 38, true)], 200).strokes
        expect(around).toHaveLength(1)
        for (const [x, y, r] of around[0]!) { expect(Math.abs(Math.hypot(x - 100, y - 100) - 44)).toBeLessThan(1.6); expect(Math.abs(r - 6)).toBeLessThan(1.2) }
        const [start, then] = [around[0]![0]!, around[0]![Math.round(around[0]!.length / 4)]!]
        expect(start[1]).toBeLessThan(70)
        expect(then[0]).toBeLessThan(start[0])
        const letter = penWay([...rectPath(0, 40, 10, 80), circle(5, 10, 8)], 200, 'i').strokes
        expect(letter).toHaveLength(2)
        expect(letter[0]![0]![1]).toBeLessThan(letter[0]!.at(-1)![1])
        expect(Math.abs(letter[1]![0]![1] - 10)).toBeLessThan(4)
        // A round dot does not get lost when it gets thin.
        for (const size of [8.5, 14.5, 20]) expect(penWay(circlePath(0, 0, size / 2), 200).strokes).toHaveLength(1)
    })

    it('keeps the bars of a heavy sign', () => {
        // Two bars across two bars, with short arms.
        const bar = (x: number, y: number, w: number, h: number) => rectPath(x, y, w, h)
        const sign = penWay([...bar(0, 30, 130, 24), ...bar(0, 76, 130, 24), ...bar(30, 0, 24, 130), ...bar(76, 0, 24, 130)], 200, '#').strokes
        expect(sign).toHaveLength(4)
        for (const stroke of sign) expect(Math.hypot(stroke.at(-1)![0] - stroke[0]![0], stroke.at(-1)![1] - stroke[0]![1])).toBeGreaterThan(95)
    })

    it('starts each letter where a hand does, and goes the way that a hand goes', async () => {
        const italic = await fontOf('InstrumentSerif-Italic'), print = await fontOf('Inter-Regular'), noto = await fontOf('NotoSans-Regular')
        const slant = (font: LoadedFont) => slantOf([...'hlbdkHIL'].map((char) => glyphPath(font, font.glyphFor(char.codePointAt(0)!), 200)), 200)
        expect(slant(italic)).toBeGreaterThan(0.15)
        expect(Math.abs(slant(print))).toBeLessThan(0.02)
        const all = (font: LoadedFont, letters: Record<string, string>) => {
            const lean = slant(font)
            expect(Object.fromEntries(Object.keys(letters).map((char) => [char, written(font, char, lean)]))).toEqual(letters)
        }
        // The stem of a "t" is before its bar, a "9" starts in its loop, and a "y" starts at its left arm.
        all(italic, {
            a: 'trvbr', b: 'tmvml', c: 'tr<mr', e: 'ml>br', f: 'tr<bl tl>tr', h: 'tmvbr', i: 'ml>br t.', k: 'tmvbl ml>br', l: 'trvbr', m: 'tl>br', n: 'tlvbr',
            o: 'tr<tr', p: 'tmvbl tl>bl', q: 'tr<bm', r: 'tl>tr', s: 'tr<bl', t: 'tmvbr tl>tr', u: 'tlvbr', x: 'tl>br tr<bl', z: 'tl>br',
            C: 'tr<br', H: 'tmvbl trvbm ml>mr', I: 'trvbl', S: 'tr<bl', 1: 'trvbm', 2: 'tl>br', 3: 'tm>bl', 5: 'tr<bl', 6: 'tr<ml', 8: 'tr<tr', 9: 'tr<bl', '!': 'trvbl b.', '?': 'tl>bl b.', ',': 'trvbl', '(': 'tr<bm',
        })
        all(print, {
            b: 'tlvml', d: 'mr<br trvbr', g: 'tr<bl', j: 'trvbl t.', t: 'tmvbr tl>tr', y: 'tlvbm trvbl', B: 'tlvbl tl>bl', E: 'tr<br ml>mr', F: 'tlvbl tl>tr ml>mr', K: 'tlvbl tr<ml mmvbr', M: 'tlvbl tlvbr', O: 'tmvtm', R: 'tlvbl tl>br', T: 'tmvbm tl>tr', X: 'tlvbr trvbl',
            0: 'trvtr', 1: 'tl>br', 4: 'trvbr trvbr', 7: 'tl>bl', '+': 'tmvbm ml>mr', '=': 'tl>tr bl>br',
        })
        // A letter that is not in the table is written from its shape, and an accent comes after its letter.
        all(noto, { π: 'tlvbl tl>br', σ: 'tr<tr', λ: 'tl>br tmvbl', 'é': 'ml>br tr<tm', 'Ö': 'tmvtm t. t.' })
    })
})

describe('handwriting', () => {
    it('gives the letters back when it is all written, and grows from the left until then', async () => {
        const words = await make(() => handwriting('Dear Sirs', { size: 200, anchor: 'left' }))
        let plain: Path = []
        await compileFilm(film(() => { const node = text('Dear Sirs', { font: 'serif', italic: true, size: 200, anchor: 'left' }); plain = node.chars.flatMap((leaf) => [...leaf.base.path!]) }))
        expect(words.ink(0)).toEqual([])
        expect(words.ink(1).length).toBe(plain.length)
        let before = 0
        const full = covered(words.ink(1)), right = (part: number) => { const box = pathBounds(words.ink(part))!; return box.x + box.width }
        for (const part of [0.15, 0.4, 0.7, 0.95]) {
            const { count } = covered(words.ink(part))
            expect(count).toBeGreaterThan(before)
            before = count
        }
        expect(before).toBeLessThan(full.count * 1.02)
        expect(right(0.2)).toBeLessThan(right(0.5))
        // The ink of the strokes fills the letters, and does not leave them by more than a pixel or two.
        const almost = covered(words.ink(0.99999), 2)
        expect(Math.abs(almost.count - full.count) / full.count).toBeLessThan(0.05)
        // The serifs are there before the outline comes, and all ink runs one way, so no part cancels another part.
        const serifs = await make(() => handwriting('HI', { size: 300 })), drawn = serifs.ink(serifs.range('HI').to - 1e-6)
        expect(covered(drawn).count / covered(serifs.ink(1)).count).toBeGreaterThan(0.97)
        for (const ring of drawn.slice(-200)) expect(signedArea(ring)).toBeGreaterThan(0)
        for (const ring of serifs.ink(1)) expect(signedArea(ring)).toBeGreaterThan(0)
    })

    it('has the point of the pen on the ink that it draws, and lifts it between two words', async () => {
        const words = await make(() => handwriting('it is', { size: 200 }))
        let down = 0, up = 0
        for (let part = 0.02; part < 1; part += 0.02) {
            const tip = words.tip(part)
            if (!tip.down) { up++; continue }
            down++
            expect(tip.lift).toBe(0)
            const { has } = covered(words.ink(part))
            const near = [0, 1, 2, 3].some((d) => [[0, 0], [d, 0], [-d, 0], [0, d], [0, -d]].some(([dx, dy]) => has(tip.x + dx!, tip.y + dy!)))
            expect(near, `the pen at ${part}`).toBe(true)
        }
        expect(down).toBeGreaterThan(10)
        expect(up).toBeGreaterThan(1)
    })

    it('moves as a hand: a lift takes some frames, and the pen slows down in a curve and at an end', async () => {
        const note = await make(() => handwriting('let us fly', { size: 200 }))
        const rate = 240, tips = Array.from({ length: Math.floor(note.seconds * rate) }, (_, i) => note.tip((i + 0.5) / rate / note.seconds))
        const lifts: { frames: number; high: number }[] = []
        tips.forEach(({ down, lift }, i) => {
            if (down) return
            if (i === 0 || tips[i - 1]!.down) lifts.push({ frames: 0, high: 0 })
            const last = lifts.at(-1)!
            last.frames++
            last.high = Math.max(last.high, lift)
        })
        expect(Math.min(...lifts.map(({ frames }) => frames / rate))).toBeGreaterThan(0.1)
        for (const { high } of lifts) { expect(high).toBeGreaterThan(200 * 0.03); expect(high).toBeLessThan(200 * 0.25) }
        // A short lift is low, and the lift between two words is longer than the one between two letters.
        expect(Math.max(...lifts.map(({ high }) => high))).toBeGreaterThan(Math.min(...lifts.map(({ high }) => high)) * 1.5)
        // It rests between words, and more between lines.
        const seconds = async (words: string) => (await make(() => handwriting(words, { size: 200 }))).seconds
        expect(await seconds('l l')).toBeGreaterThan(await seconds('ll') + 0.08)
        expect(await seconds('l\nl')).toBeGreaterThan(await seconds('l l') + 0.08)
        const speeds = async (words: string, down: boolean) => {
            const pace = await make(() => handwriting(words, { size: 400 })), out: number[] = []
            for (let t = 0; t < pace.seconds - 1 / 200; t += 1 / 200) { const a = pace.tip(t / pace.seconds), b = pace.tip((t + 1 / 200) / pace.seconds); if (a.down === down && b.down === down) out.push(Math.hypot(b.x - a.x, b.y - a.y)) }
            return out
        }
        // A stem is fast in its middle and slow at its ends, the turn at the foot of an "l" is slow, and the way through the air starts softly.
        const stem = await speeds('I', true), foot = await speeds('l', true), air = await speeds('l l', false)
        expect(stem.at(-1)!).toBeLessThan(Math.max(...stem) * 0.7)
        expect(Math.min(...foot.slice(Math.round(foot.length * 0.5), -6))).toBeLessThan(Math.max(...foot) * 0.75)
        expect(air[0]!).toBeLessThan(Math.max(...air) * 0.3)
    })

    it('joins letters that touch, and writes their bars and dots after that', async () => {
        const lifts = (note: Handwriting) => { let count = 0, before = true; for (let i = 1; i < 2000; i++) { const { down } = note.tip(i / 2000); if (!down && before) count++; before = down } return count }
        const apart = await make(() => handwriting('nute', { size: 200 })), joined = await make(() => handwriting('nute', { size: 200, tracking: -0.11 }))
        expect(lifts(apart)).toBe(4)
        expect(lifts(joined)).toBe(1)
        // The bar of the "t" is last: from its lift to the end, the pen goes straight to the right.
        const tips = Array.from({ length: 1000 }, (_, i) => joined.tip(i / 1000)), bar = tips.slice(tips.map(({ down }) => down).lastIndexOf(false) + 1)
        expect(Math.max(...bar.map(({ y }) => y)) - Math.min(...bar.map(({ y }) => y))).toBeLessThan(10)
        expect(bar.at(-1)!.x).toBeGreaterThan(bar[0]!.x + 20)
        // The ink of a letter that waits for its bar is there, and no letter is there two times.
        const almost = covered(joined.ink(0.97)), full = covered(joined.ink(1))
        expect(almost.count / full.count).toBeGreaterThan(0.93)
        expect(almost.count).toBeLessThanOrEqual(full.count * 1.01)
    })

    it('finds the part of the writing that some words are', async () => {
        const note = await make(() => handwriting('no, no, no.\nI am an enthusiast, but', { size: 60, maxWidth: 400 }))
        const name = note.range('enthusiast'), comma = note.range('enthusiast,')
        expect(comma.from).toBe(name.from)
        expect(comma.to).toBeGreaterThan(name.to)
        expect(note.range('am an').to).toBeLessThan(name.from)
        expect(note.range('but').to).toBeCloseTo(1, 9)
        const places = [0, 1, 2].map((occurrence) => note.range({ words: 'no', occurrence }))
        expect(places[0]!.from).toBe(0)
        expect(places[0]!.to).toBeLessThan(places[1]!.from)
        expect(places[1]!.to).toBeLessThan(places[2]!.from)
        expect(() => note.range('no')).toThrow('at 3 places of the text')
        expect(() => note.range({ words: 'no', occurrence: 3 })).toThrow('There is no occurrence 3')
        expect(() => note.range('thus')).toThrow('only as a part of a word')
        expect(() => note.range('was')).toThrow('the words "was" are not in the text')
        expect(() => note.range('')).toThrow('give words of the text')
    })

    const paths = (compiled: CompiledFilm, time: number) => compiled.frame(time).ops as readonly PathOp[]

    it('writes on the timeline at the pace of a hand, with a pen', async () => {
        let note!: Handwriting
        const compiled = await compileFilm(film({ fps: 10, bloom: 0 }, (s) => {
            note = handwriting('A note', { size: 100, color: '#112233' }).at(0, 100).hold(dipPen())
            s.play(note.write())
            s.wait(1)
        }))
        const { seconds } = note
        expect(seconds).toBeGreaterThan(1)
        expect(seconds).toBeLessThan(8)
        expect(compiled.duration).toBeCloseTo(seconds + 1, 6)
        expect(paths(compiled, seconds / 2).length).toBeGreaterThan(4)
        expect(paths(compiled, seconds / 2)[0]!.fill).toEqual([0x11, 0x22, 0x33, 1])
        // At the end there is one path of ink, and no pen. It is one path from frame to frame, so it is drawn at the cost of a text.
        expect(paths(compiled, seconds + 0.5)).toHaveLength(1)
        expect(paths(compiled, seconds + 0.5)[0]!.path).toBe(paths(compiled, seconds + 0.7)[0]!.path)
    })

    it('holds a pen at its nib, turned and scaled or not, and moves it up in a lift', async () => {
        const nibs: Record<string, [number, number]> = {}
        for (const [name, pen] of Object.entries({ plain: () => dipPen(), small: () => dipPen().scale(0.5), turned: () => dipPen().rotate(0.4), apart: () => dipPen().at(300, 80), 'in a group': () => group(dipPen()) })) {
            let note!: Handwriting
            const compiled = await compileFilm(film({ bloom: 0 }, (s) => { note = handwriting('Dear', { size: 300 }).at(40, 30).hold(pen()); s.play(note.write({ duration: 4 })); s.wait(1) }))
            for (const part of [0.1, 0.4, 0.7]) {
                const tip = note.tip(part), ops = paths(compiled, part * 4)
                // The nib is the one that has the point of the pen. The shadow and the ink are under it.
                const point = pathBounds(ops[2]!.path)!, at = [point.x - 1000, point.y + point.height - 570]
                expect(Math.hypot(at[0]! - tip.x, at[1]! - (tip.y - tip.lift)), `${name} at ${part}`).toBeLessThan(name === 'turned' ? 14 : 4)
                nibs[`${name} ${part}`] = [at[0]!, at[1]!]
            }
        }
        const note = await make(() => handwriting('i i', { size: 300 }))
        expect(Math.max(...Array.from({ length: 200 }, (_, i) => note.tip(i / 200).lift))).toBeGreaterThan(20)
        await expect(make(() => handwriting('a').hold('a pen' as never))).rejects.toThrow('hold: the pen is the string "a pen"')
    })

    it('has the bounds of its text, whatever is written and with a pen', async () => {
        const boxes: unknown[] = []
        await compileFilm(film((s) => {
            const look = { font: 'serif', italic: true, size: 100 } as const, sides = ({ left, top, right, bottom }: ReturnType<typeof boxOf>) => [left, top, right, bottom].map((value) => Math.round(value * 100))
            expect(sides(boxOf(handwriting('Dear Sirs', look)))).toEqual(sides(boxOf(text('Dear Sirs', { ...look, leading: 1.5 }))))
            const plain = text('Dear Sirs', { font: 'serif', italic: true, size: 100 }).at(300, 200)
            const box = plain.bounds(), round = ({ x, y, width, height }: typeof box) => [x, y, width, height].map((value) => Math.round(value * 100))
            boxes.push(round(box), ...[0, 0.5, 1].map((written) => round(handwriting('Dear Sirs', { size: 100, written }).at(300, 200).bounds())), round(handwriting('Dear Sirs', { size: 100, written: 0.5 }).at(300, 200).hold(dipPen()).bounds()))
            s.wait(1)
        }))
        for (const box of boxes) expect(box).toEqual(boxes[0])
    })

    it('takes a new color, and starts with the part that the film gives', async () => {
        const compiled = await compileFilm(film({ bloom: 0 }, (s) => {
            const note = handwriting('Dear', { size: 100, color: '#0000ff', written: 1 })
            s.add(note); s.wait(1)
            note.color('#ff0000'); s.wait(1)
            s.play(recolor(note, '#00ff00', { duration: 1 })); s.wait(1)
        }))
        expect([0.5, 1.5, 3.5].map((time) => paths(compiled, time)[0]!.fill)).toEqual([[0, 0, 255, 1], [255, 0, 0, 1], [0, 255, 0, 1]])
        const half = await compileFilm(film({ bloom: 0 }, (s) => { s.add(handwriting('Dear', { size: 100, written: 0.5 })); s.wait(1) }))
        const all = await compileFilm(film({ bloom: 0 }, (s) => { s.add(handwriting('Dear', { size: 100, written: 1 })); s.wait(1) }))
        expect(pathBounds(paths(half, 0.5)[0]!.path)!.width).toBeLessThan(pathBounds(paths(all, 0.5)[0]!.path)!.width * 0.8)
    })

    it('is written by the verb write, by a motion of its progress, and by its copy on its own', async () => {
        let note!: Handwriting
        const verb = await compileFilm(film({ bloom: 0 }, (s) => { note = handwriting('Dear', { size: 100 }); s.play(write(note)) }))
        expect(verb.duration).toBeCloseTo(note.seconds, 6)
        expect(paths(verb, note.seconds / 2)).toHaveLength(1)
        // Other nodes of one call are written as outlines, at the same time.
        const both = await compileFilm(film({ bloom: 0 }, (s) => { s.play(write([handwriting('Dear', { size: 100 }), circle(20).fill('ink')], { duration: 2 })) }))
        expect(both.duration).toBeCloseTo(2, 6)
        expect(paths(both, 1.99)).toHaveLength(2)
        const part = await compileFilm(film({ bloom: 0 }, (s) => { s.play(handwriting('Dear', { size: 100 }).progress.to(0.5)) }))
        expect(paths(part, 0.9)).toHaveLength(1)
        // The rest of the writing takes the time of the rest, and a motion that is not played changes nothing.
        const rest = await compileFilm(film({ bloom: 0 }, (s) => { const one = handwriting('Dear', { size: 100 }); s.play(one.progress.to(0.5, { duration: 1 })); s.play(one.write()) }))
        expect(rest.duration).toBeCloseTo(1 + note.seconds / 2, 6)
        const unplayed = await compileFilm(film({ bloom: 0 }, (s) => { const one = handwriting('Dear', { size: 100 }); void one.write(); void one.progress.to(1); s.play(one.write()) }))
        expect(unplayed.duration).toBeCloseTo(note.seconds, 6)
        const copy = await compileFilm(film({ bloom: 0 }, (s) => { const first = handwriting('Dear', { size: 100 }); s.add(first); s.play(first.clone().at(0, 300).write({ duration: 1 })); s.wait(1) }))
        expect(paths(copy, 1.5)).toHaveLength(1)
        expect(pathBounds(paths(copy, 1.5)[0]!.path)!.y).toBeGreaterThan(700)
    })

    it('takes the font of the film', async () => {
        const inks: Record<string, Path> = {}
        await compileFilm(film({ font: 'mono' }, (s) => { inks['film'] = handwriting('Dear', { size: 100 }).ink(1); inks['named'] = handwriting('Dear', { size: 100, font: 'mono' }).ink(1); s.wait(1) }))
        expect(inks['film']).toEqual(inks['named'])
    })

    it('names the pen that leaves the frame', async () => {
        const { diagnostics } = await checkFilm(film({ fps: 10 }, (s) => { s.play(handwriting('May', { size: 70, anchor: 'left' }).at(-700, -300).hold(dipPen()).write()); s.wait(1) }), { motion: true })
        expect(diagnostics.map(({ message }) => message).join()).toContain('of a dip pen')
    })

    it('says what is wrong', async () => {
        await expect(make(() => handwriting('  '))).rejects.toThrow('give the words to write')
        await expect(make(() => handwriting('a', { written: 2 }))).rejects.toThrow('written is 2')
        await expect(make(() => handwriting('a', { size: 0 }))).rejects.toThrow('size is 0')
        await expect(make(() => handwriting('a', { size: NaN }))).rejects.toThrow('size is NaN')
        await expect(make(() => handwriting('\u200b'))).rejects.toThrow('has no letter that draws something')
        await expect(make(() => handwriting('a \u{10FFFD}'))).rejects.toThrow('no font has a letter for')
        const same = await make(() => handwriting('a', { size: 100, font: undefined })), usual = await make(() => handwriting('a', { size: 100 }))
        expect(same.ink(1)).toEqual(usual.ink(1))
    })
})
