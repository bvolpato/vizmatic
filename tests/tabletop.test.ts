import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { checkFilm, compileFilm, film, flatOps, isSuspend, pathBounds, type CompiledFilm, type Frame, type Stage } from '../src/stage'
import { bundleGpuFilm, type GpuFilmSource } from '../src/stage/gpu-source'
import { tabletop, type Tabletop, type TabletopOptions, type TableThing } from '../src/tabletop'
import { seenBy, onTable } from '../src/tabletop/project'

// The film of the catalog imports the package. Here it gets the source of it, and no build that can be old.
vi.mock('vizmatic/stage', () => import('../src/stage'))
vi.mock('vizmatic/tabletop', () => import('../src/tabletop'))

/** A film of one table, and the table. */
async function filmOf(options: TabletopOptions, seconds = 6): Promise<{ made: CompiledFilm; table: Tabletop }> {
    let table: Tabletop
    const made = await compileFilm(film({ fps: 30, bloom: 0 }, (s: Stage) => { table = tabletop(s, { view: 'flat', sway: 0, ...options }); s.wait(seconds) }))
    return { made, table: table! }
}
async function frameOf(made: CompiledFilm, time: number): Promise<Frame> {
    try { return made.frame(time) } catch (error) { if (!isSuspend(error)) throw error; await error.promise; return frameOf(made, time) }
}
const found = async (options: TabletopOptions, seconds = 6) => (await checkFilm((await filmOf(options, seconds)).made)).diagnostics.filter(({ code }) => code === 'film.tabletop').map(({ message }) => message)
const things = (...list: TableThing[]): TabletopOptions => ({ things: list, camera: { shot: 'wide' } })

describe('the layout of a tabletop', () => {
    it('puts cells side by side, makes a row that is too wide smaller, and gives each cell its own id', async () => {
        const { table } = await filmOf({ things: (_, { row }) => row(['a', 'long', 'a'], { y: 40, gap: 20 }) })
        const { atoms, boxes } = table.state(1), slabs = atoms.filter((atom) => atom.atom === 'slab')
        expect(slabs.map(({ of }) => of)).toEqual(['a', 'long', 'a#2'])
        for (let i = 1; i < 3; i++) expect(slabs[i]!.x - slabs[i - 1]!.x).toBeCloseTo((slabs[i]!.w + slabs[i - 1]!.w) / 2 + 20, 6)
        expect((slabs[0]!.x - slabs[0]!.w / 2 + slabs[2]!.x + slabs[2]!.w / 2) / 2).toBeCloseTo(0, 6)
        expect(boxes.get('long')!.y).toBe(40)
        const wide = (await filmOf({ things: (_, { row }) => row(Array.from({ length: 30 }, (_, i) => `word${i}`), { most: 900 }) })).table.state(1).atoms.filter((atom) => atom.atom === 'slab')
        expect(wide[29]!.x + wide[29]!.w / 2 - wide[0]!.x + wide[0]!.w / 2).toBeCloseTo(900, 3)
    })

    it('cuts one body into its blocks', async () => {
        const { table } = await filmOf({ things: (t, { row, cut }) => cut(row(['The', 'cat', '.']), () => (t < 1 ? 0 : 1)) })
        const whole = table.state(0.5).atoms.filter((atom) => atom.atom === 'slab'), cut = table.state(2).atoms.filter((atom) => atom.atom === 'slab')
        expect(whole.map(({ joinLeft, joinRight }) => [joinLeft, joinRight])).toEqual([[0, 1], [1, 1], [1, 0]])
        for (let i = 1; i < 3; i++) expect(whole[i]!.x - whole[i]!.w / 2).toBeCloseTo(whole[i - 1]!.x + whole[i - 1]!.w / 2, 6)
        expect(cut.every(({ joinLeft, joinRight }) => joinLeft === 0 && joinRight === 0)).toBe(true)
        expect(cut[1]!.x - cut[1]!.w / 2 - (cut[0]!.x + cut[0]!.w / 2)).toBeCloseTo(0.17 * 96, 4)
    })

    it('knows when a thing comes and goes, and that a cell is not known yet', async () => {
        const { table } = await filmOf({ things: [{ kind: 'label', text: 'token', on: 2, off: 4 }, { kind: 'table', rows: [['1', 'a'], ['2', null]] }] })
        const there = (t: number) => table.state(t).atoms.some(({ of }) => of === 'label:token')
        expect([1.9, 2.3, 4.2, 4.5].map(there)).toEqual([false, true, true, false])
        const prints = table.state(1).atoms.flatMap((atom) => (atom.atom === 'slab' ? [atom.prints.map(({ text }) => text)] : []))
        expect(prints).toEqual([['1', 'a'], ['2']])
    })

    it('goes from picture to picture, and keeps what both have', async () => {
        const { table } = await filmOf({ pictures: [{ things: [{ kind: 'block', text: 'hero', x: -200 }, { kind: 'label', text: 'old' }] }, { at: 2, by: 'along', things: [{ kind: 'block', text: 'hero', x: 300 }, { kind: 'label', text: 'new' }] }] })
        const ids = (t: number) => [...new Set(table.state(t).atoms.map(({ of }) => of))].sort()
        expect(ids(1)).toEqual(['hero', 'label:old'])
        expect(ids(2.4)).toEqual(['hero', 'label:new', 'label:old'])
        expect(ids(3.5)).toEqual(['hero', 'label:new'])
        // What both have stays before the camera.
        expect(table.box('hero', 1)!.x).toBe(-200)
        expect(table.box('hero', 4)!.x).toBe(300)
        expect(table.state(1.99).place).toBe(0)
        expect(table.state(3.5).place).toBe(1)
    })

    it('is the same for each order of the frames', async () => {
        const options: TabletopOptions = { things: (_, { row, go, keys }) => [...row(['a', 'b'].map((text) => ({ text, lit: go(1) }))), { kind: 'label', id: 'n', text: keys(0, [1, 5], [2, 9]).toFixed(2) }] }, one = (await filmOf(options)).table, two = (await filmOf(options)).table
        const times = [0.3, 4, 1.2, 2.5], plain = (t: Tabletop, time: number) => JSON.stringify(t.state(time).atoms)
        const forward = times.map((time) => plain(one, time)), back = [...times].reverse().map((time) => plain(two, time)).reverse()
        expect(back).toEqual(forward)
    })
})

describe('the two views of a tabletop', () => {
    it('have one layout: a place goes back to the table, and the camera from above sees it there', async () => {
        const { table } = await filmOf(things({ kind: 'block', text: 'a' })), seen = seenBy(table.state(1).pose)
        for (const [x, y, high] of [[0, 0, 0], [-800, 400, 0], [640, -380, 0.8], [900, -500, 0.2]] as const) {
            const p = onTable(x / 100, -y / 100, high), q = seen([p.x, p.y, high])!
            expect(q.x).toBeCloseTo(x, 3)
            expect(q.y).toBeCloseTo(y, 3)
        }
    })

    it('are chosen by the option, and then by the environment, also in the bundle of a page', async () => {
        const view = async (options: Partial<TabletopOptions>) => { let table: Tabletop; await compileFilm(film({ fps: 30 }, (s: Stage) => { table = tabletop(s, { things: [{ kind: 'block', text: 'a' }], ...options }); s.wait(1) })); return table!.view }
        const before = process.env.VIZMATIC_TABLETOP
        try {
            delete process.env.VIZMATIC_TABLETOP
            expect(await view({})).toBe('solid')
            process.env.VIZMATIC_TABLETOP = 'flat'
            expect(await view({})).toBe('flat')
            expect(await view({ view: 'solid' })).toBe('solid')
            const bundle = new TextDecoder().decode(await bundleGpuFilm({ file: resolve('catalog/examples/tabletop.ts') } as GpuFilmSource))
            expect(bundle).toMatch(/from"\.\/engine\/stage\.js"/)
            expect(bundle).not.toContain('VIZMATIC_TABLETOP||')
            expect(bundle).toContain('"flat"')
        } finally { if (before === undefined) delete process.env.VIZMATIC_TABLETOP; else process.env.VIZMATIC_TABLETOP = before }
    })

    it('draw the words of the flat view as text, at their places', async () => {
        const { made } = await filmOf(things({ kind: 'label', text: 'HIM', x: -300, y: 120, size: 80 })), frame = await frameOf(made, 1)
        const glyphs = flatOps(frame.ops).flatMap((op) => (op.kind === 'path' && op.node?.parent && (op.node.parent as { source?: string }).source === 'HIM' ? [pathBounds(op.path)!] : []))
        expect(glyphs).toHaveLength(3)
        const x0 = Math.min(...glyphs.map((b) => b.x)), x1 = Math.max(...glyphs.map((b) => b.x + b.width)), y0 = Math.min(...glyphs.map((b) => b.y)), y1 = Math.max(...glyphs.map((b) => b.y + b.height))
        expect((x0 + x1) / 2 - 960).toBeCloseTo(-300, -0.5)
        // The middle of a capital is at y.
        expect((y0 + y1) / 2 - 540).toBeCloseTo(120, 0)
    })
})

describe('the camera of a tabletop', () => {
    it('looks from a chair by default, with what stands upright in the picture, and has all of the layout in the frame', async () => {
        const { table } = await filmOf({ things: [{ kind: 'block', text: 'a' }] }), { pose } = table.state(1), seen = seenBy(pose)
        const low = seen([3, 0, 0])!, high = seen([3, 0, 2])!
        expect(low.x).toBeCloseTo(high.x, 6)
        expect(high.y).toBeLessThan(low.y - 100)
        for (const [x, y] of [[-900, 440], [900, 440], [-900, -400], [900, -400]] as const) { const p = onTable(x / 100, -y / 100, 0), q = seen([p.x, p.y, 0])!; expect(Math.abs(q.x)).toBeLessThan(945); expect(Math.abs(q.y)).toBeLessThan(530) }
        // The far edge of the table is over the layout.
        expect(seen([0, 9.4, 0])!.y).toBeLessThan(seen([0, 5, 0])!.y - 60)
    })

    it('goes to a thing, and moves the focus', async () => {
        const { table } = await filmOf({ things: [{ kind: 'block', text: 'a', x: -500 }, { kind: 'block', text: 'b', x: 500 }], camera: [{ shot: 'wide' }, { at: 1, shot: 'near', on: 'a', seconds: 1 }, { at: 3, shot: 'near', on: 'a', focus: 'b', seconds: 1 }] })
        const at = (t: number, x: number) => seenBy(table.state(t).pose)([x / 100, 0, 0])!.x
        expect(at(0.5, -500)).toBeCloseTo(-500, 3)
        expect(Math.abs(at(2.5, -500))).toBeLessThan(5)
        expect(table.state(1.5).moving).toBe(true)
        expect((table.state(2.5).pose.focus as readonly number[])[0]).toBeCloseTo(-5, 1)
        expect((table.state(4.5).pose.focus as readonly number[])[0]).toBeCloseTo(5, 1)
    })

    it('stops at shots that cannot be', async () => {
        const stops = (camera: unknown, message: RegExp) => expect(filmOf({ things: [{ kind: 'block', text: 'a' }], camera: camera as never }).then(({ table }) => table.state(1))).rejects.toThrow(message)
        await stops({ shot: 'fly' }, /is "fly"\. Give 'table', 'wide'/)
        await stops([{}, { shot: 'near', on: 'a' }], /has no time\. Give when the camera starts/)
        await stops([{}, { at: 1, shot: 'near', on: 'zebra' }], /goes to "zebra", and no such thing is in its picture/)
        await stops([{}, { at: 1, shot: 'near', on: 'a', seconds: 2 }, { at: 2 }], /Give a later time, or a shorter way/)
        await stops([{}, { at: 1, shot: 'near' }], /looks at nothing\. Give on:/)
    })
})

describe('the guards of a tabletop', () => {
    it('find nothing in a film that reads well', async () => {
        expect(await found({ strip: { parts: ['one', 'two'], at: [0, 3] }, things: (_, { row }) => [...row(['The', 'cat'].map((text, i) => ({ text, num: String(i) })), { y: -60 }), { kind: 'label', text: 'token', means: 'a piece of text that has one number', y: 300 }], camera: { shot: 'wide' } })).toEqual([])
    })

    it('find a thing that flashes', async () => {
        expect(await found({ things: (t) => [{ kind: 'block', text: 'a' }, ...(t > 2 && t < 2.07 ? [{ kind: 'card', id: 'late', w: 300, h: 100, y: 300 } as TableThing] : [])], camera: { shot: 'wide' } })).toEqual([expect.stringMatching(/"late" is there for 2 frames\. A viewer sees a flash/)])
        expect(await found({ things: (t) => (t > 2 && t < 2.05 ? [] : [{ kind: 'block', text: 'a' } as TableThing]), camera: { shot: 'wide' } })).toEqual([expect.stringMatching(/"a" is gone for 1 frame, and then it is back/)])
    })

    it('find a text that is too small, too short, or too long', async () => {
        expect(await found(things({ kind: 'label', text: 'small words', size: 30 }))).toEqual([expect.stringMatching(/"small words" of a label is (29|30) px at the most, and 44 px is the least/)])
        expect(await found(things({ kind: 'block', text: 'a', y: -200 }, { kind: 'label', text: 'too short', on: 2, off: 3 }))).toEqual([expect.stringMatching(/The label "too short" can be read for 1\.\d* s\. A viewer needs 2 s/)])
        expect(await found(things({ kind: 'label', text: 'token', means: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen' }))).toEqual([expect.stringMatching(/has 15 words\. Say it in 14 words or fewer/)])
        expect(await found(things({ kind: 'label', text: 'one two three four five six seven', y: -200 }, { kind: 'label', text: 'eight nine ten eleven twelve thirteen', y: 200 }))).toEqual([expect.stringMatching(/^13 words of text are on the picture at one time/)])
    })

    it('count only the frames in which a text can be read', async () => {
        // The camera is on its way for two of the three seconds.
        const messages = await found({ things: [{ kind: 'block', text: 'a', x: -600, y: 200 }, { kind: 'block', text: 'b', x: 600, y: -200 }, { kind: 'label', text: 'in a move', x: -600, y: 340, on: 1, off: 4 }], camera: [{ shot: 'wide' }, { at: 1, shot: 'macro', on: 'b', seconds: 1 }, { at: 3.4, shot: 'wide', seconds: 1 }] })
        expect(messages).toEqual([expect.stringMatching(/"in a move" can be read for [01](\.\d+)? s, and it is there for 3\.\d* s: in the rest of the time the camera moves fast/)])
    })

    it('find texts on each other, covered, or out of the part of the frame that can be read', async () => {
        expect(await found(things({ kind: 'label', text: 'over here' }, { kind: 'label', id: 'two', text: 'and here too', y: 8 }))).toEqual([expect.stringMatching(/The texts "over here" and "and here too" are on each other/)])
        expect(await found(things({ kind: 'label', text: 'behind', y: 0 }, { kind: 'block', text: '', x: 0, y: 0, w: 500, size: 150 }))).toContainEqual(expect.stringMatching(/covers the text "behind"/))
        expect(await found(things({ kind: 'label', text: 'far out at the right', x: 800 }))).toEqual([expect.stringMatching(/"far out at the right" .* goes out of the part of the frame that can be read, \d+ px to the right/)])
        // From a chair, a block hides what lies behind it.
        expect(await found({ things: [{ kind: 'card', w: 500, h: 110, text: 'hidden words', y: -80 }, { kind: 'block', text: 'tall', size: 150, y: 60 }] })).toContainEqual(expect.stringMatching(/"tall" covers the text "hidden words"|are on each other/))
    })
})

describe('a tabletop stops', () => {
    const stops = (options: unknown, message: RegExp) => expect(filmOf(options as TabletopOptions).then(({ table }) => table.state(1))).rejects.toThrow(message)
    it('at options that cannot be, with what to give', async () => {
        await stops({ things: [], wrong: 1 }, /there is no option wrong\. The options are look, theme, place/)
        await stops({}, /there are no things\. Give things/)
        await stops({ things: [], pictures: [{ things: [] }] }, /there are things and pictures/)
        await stops({ things: [], look: 'glass' }, /look is "glass"\. Give 'porcelain', 'letterpress', or one of your own/)
        await stops({ things: [], place: 'moon' }, /place is "moon"\. Give 'daylight', 'workbench', 'nightHall'/)
        await stops({ things: [], light: 'midnight' }, /there is no light "midnight" in the place daylight\. The lights are 'noon'/)
        await stops({ things: [], strip: { parts: ['a'] } }, /Give 3 to 5 names/)
        await stops({ things: [], spotlight: [[3, 'a'], [2, null]] }, /Give times that rise/)
        expect(() => tabletop({} as Stage, { things: [] })).toThrow(/the first argument is not the stage/)
    })

    it('at things that cannot be, with what to give', async () => {
        await stops({ things: [{ kind: 'blok' }] }, /the kind of a thing is "blok" at \d\.\d\d s\. The kinds are block, plate/)
        await stops({ things: [{ kind: 'block', txt: 'a' }] }, /the block has no txt\. It has text, num/)
        await stops({ things: [{ kind: 'block', id: 'a' }, { kind: 'plate', id: 'a', text: '1' }] }, /two things have the id "a" at \d\.\d\d s/)
        await stops({ things: [{ kind: 'arrow', from: 'x', to: [0, 0] }] }, /an arrow goes to "x", and no such thing is there at \d\.\d\d s/)
        await stops({ things: [{ kind: 'label', text: 3 }] }, /Give a text: String\(value\)/)
        await stops({ things: [{ kind: 'block', text: 'a', x: NaN }] }, /x of the block "a" is NaN/)
        await stops({ things: [{ kind: 'bars', values: [{ name: 'a', value: -1 }] }] }, /Give a name and a value that is not under 0/)
        await stops({ things: [{ kind: 'table', rows: [['1']], find: 4 }] }, /find of the table "table" is 4, and it has 1 rows/)
        await stops({ things: [{ kind: 'model', stand: true }] }, /a model cannot stand/)
        await stops({ things: [{ kind: 'solid', of: 'bell' }] }, /there is no solid "bell"/)
    })
})

describe('the film of the catalog', () => {
    it('has no finding', async () => {
        const module = await import(resolve('catalog/examples/tabletop.ts')), report = await checkFilm(module.default)
        expect(report.diagnostics.filter(({ severity }) => severity === 'error').map(({ message }) => message)).toEqual([])
        expect(readFileSync('catalog/examples/tabletop.ts', 'utf8')).toContain("from 'vizmatic/tabletop'")
    })
})
