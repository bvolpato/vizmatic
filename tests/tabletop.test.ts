import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { checkFilm, compileFilm, film, flatOps, isSuspend, narrated, pathBounds, type CompiledFilm, type Frame, type SceneFunction, type Stage, type TimingFile } from '../src/stage'
import { bundleGpuFilm, type GpuFilmSource } from '../src/stage/gpu-source'
import { daylight, porcelain, signal, tabletop, warm, type Tabletop, type TabletopOptions, type TableShotName, type TableThing } from '../src/tabletop'
import { cellColor, type TableAtom } from '../src/tabletop/atoms'
import { lightAt, themed } from '../src/tabletop/looks'
import { Type } from '../src/tabletop/measure'
import { MOST, pack } from '../src/tabletop/pack'
import { onTable, seenBy } from '../src/tabletop/project'
import { ANY_WORDS, Sheets } from '../src/tabletop/sheets'
import type { State } from '../src/tabletop/state'

// The film of the catalog imports the package. Here it gets the source of it, and no build that can be old.
vi.mock('vizmatic/stage', () => import('../src/stage'))
vi.mock('vizmatic/tabletop', () => import('../src/tabletop'))

/** A film of one table, and the table. */
async function filmOf(options: TabletopOptions, seconds = 6, fps = 30): Promise<{ made: CompiledFilm; table: Tabletop; state: (t: number) => State }> {
    let table: Tabletop
    const made = await compileFilm(film({ fps, bloom: 0 }, (s: Stage) => { table = tabletop(s, { view: 'flat', sway: 0, ...options }); s.wait(seconds) }))
    return { made, table: table!, state: table!.node.data['stateAt'] as (t: number) => State }
}
async function frameOf(made: CompiledFilm, time: number): Promise<Frame> {
    try { return made.frame(time) } catch (error) { if (!isSuspend(error)) throw error; await error.promise; return frameOf(made, time) }
}
const atoms = async (things: TableThing[], t = 1): Promise<TableAtom[]> => (await filmOf({ things })).state(t).atoms
const slabs = (list: readonly TableAtom[]) => list.filter((atom) => atom.atom === 'slab')
const words = (list: readonly TableAtom[]) => list.filter((atom) => atom.atom === 'words')
const said = (list: readonly TableAtom[]) => list.flatMap((atom) => (atom.atom === 'slab' ? atom.prints.map(({ text }) => text) : atom.atom === 'words' ? [atom.text] : []))
const wide = new Type('sans'), look = themed(porcelain, signal)

describe('the layout of a tabletop', () => {
    it('puts cells side by side, makes a row that is too wide smaller, and gives each cell its own id and time', async () => {
        const { state } = await filmOf({ things: (_, { row }) => row(['a', 'long', 'a'], { y: 40, gap: 20, on: 1, each: 0.5 }) })
        const list = slabs(state(4).atoms)
        expect(list.map(({ of }) => of)).toEqual(['a', 'long', 'a#2'])
        for (let i = 1; i < 3; i++) expect(list[i]!.x - list[i - 1]!.x).toBeCloseTo((list[i]!.w + list[i - 1]!.w) / 2 + 20, 6)
        expect((list[0]!.x - list[0]!.w / 2 + list[2]!.x + list[2]!.w / 2) / 2).toBeCloseTo(0, 6)
        expect(state(4).boxes.get('long')!.y).toBe(40)
        expect([1.3, 1.7, 2.2].map((t) => slabs(state(t).atoms).length)).toEqual([1, 2, 3])
        const small = slabs((await filmOf({ things: (_, { row }) => row(Array.from({ length: 30 }, (_, i) => `word${i}`), { most: 900 }) })).state(1).atoms)
        expect(small[29]!.x + small[29]!.w / 2 - small[0]!.x + small[0]!.w / 2).toBeCloseTo(900, 3)
    })

    it('cuts one body into its blocks', async () => {
        const { state } = await filmOf({ things: (t, { row, cut }) => cut(row(['The', 'cat', '.']), () => (t < 1 ? 0 : 1)) }), whole = slabs(state(0.5).atoms), cut = slabs(state(2).atoms)
        expect(whole.map(({ joinLeft, joinRight }) => [joinLeft, joinRight])).toEqual([[0, 1], [1, 1], [1, 0]])
        for (let i = 1; i < 3; i++) expect(whole[i]!.x - whole[i]!.w / 2).toBeCloseTo(whole[i - 1]!.x + whole[i - 1]!.w / 2, 6)
        expect(cut.every(({ joinLeft, joinRight }) => joinLeft === 0 && joinRight === 0)).toBe(true)
        expect(cut[1]!.x - cut[1]!.w / 2 - (cut[0]!.x + cut[0]!.w / 2)).toBeCloseTo(0.17 * 96, 4)
    })

    it('knows when a thing comes and goes, what is over what, and that a cell is not known yet', async () => {
        const { state } = await filmOf({ things: [{ kind: 'label', text: 'token', on: 2, off: 4, layer: 1 }, { kind: 'table', rows: [['1', 'a'], ['2', null]] }] })
        expect([1.9, 2.3, 4.2, 4.5].map((t) => state(t).atoms.some(({ of }) => of === 'label:token'))).toEqual([false, true, true, false])
        expect(said(state(1).atoms)).toEqual(['1', 'a', '2'])
        expect(state(3).atoms.map(({ kind }) => kind)).toEqual(['table', 'table', 'label'])
    })

    it('makes of each kind what its options say', async () => {
        const [lifted] = slabs(await atoms([{ kind: 'plate', text: '1', lift: 40 }])), [label] = words(await atoms([{ kind: 'label', text: 'up', stand: true }]))
        expect(lifted!.lift).toBe(40)
        expect(label!.stand).toBe(true)
        expect(slabs(await atoms([{ kind: 'table', rows: [['1'], ['2']], find: 1, found: 1 }])).map(({ lit }) => lit)).toEqual([0, 1])
        expect(slabs(await atoms([{ kind: 'bars', h: 400, max: 20, values: [{ name: 'a', value: 10 }] }]))[0]!.h).toBe(200)
        expect(said(await atoms([{ kind: 'bars', unit: ' ms', values: [{ name: 'a', value: 2.5 }] }]))).toContain('2.5 ms')
        expect([cellColor(look, 1), cellColor(look, -1)]).toEqual([signal.vector.plus, signal.vector.minus])
        const [, , beam] = await atoms([{ kind: 'block', text: 'a', x: -300 }, { kind: 'block', text: 'b', x: 300 }, { kind: 'beam', from: 'a', to: 'b', value: 0.25, width: 40 }])
        expect(beam).toMatchObject({ atom: 'beam', width: 10, x: -300, tx: 300 })
        expect(said(await atoms([{ kind: 'counter', value: -1234567 }])).join('')).toBe('−1,234,567')
        expect((await atoms([{ kind: 'tower', levels: ['a', 'b'], spread: 5 }])).map((atom) => (atom.atom === 'slab' ? Math.round(atom.y) : 0)).reduce((a, b) => a - b)).toBe(92 + 60)
    })

    it('brings a line to the side of a part that has others over it', async () => {
        const { state } = await filmOf({ things: [{ kind: 'tower', id: 'stack', w: 600, levels: ['a', 'b', 'c', 'd'] }, { kind: 'plate', id: 'p', text: '1', x: -800, y: -300 }, { kind: 'arrow', id: 'up', from: 'p', to: 'stack.0', tip: false }] }), box = state(1).boxes.get('stack.0')!, line = state(1).atoms.find(({ id }) => id === 'up')
        expect(line).toMatchObject({ tx: -318 })
        expect(line?.atom === 'line' && Math.abs(line.ty - box.y) < box.h / 2).toBe(true)
    })

    it('lands on the table, and does not go under it', async () => {
        const things: TableThing[] = [{ kind: 'block', text: 'a' }, { kind: 'plate', text: '1', x: 300 }, { kind: 'card', w: 200, h: 100, x: -300 }, { kind: 'paper', w: 200, h: 200, y: 200 }, { kind: 'vector', values: [1, 2], y: -200 },
            { kind: 'tiles', n: 4, cols: 2, tone: () => 'body', x: 600 }, { kind: 'counter', value: 4, x: -600 }, { kind: 'model', w: 200, h: 100, y: 400 }, { kind: 'layer', w: 200, y: -400 }, { kind: 'tower', levels: ['a', 'b', 'c'], x: 700, w: 200, y: 300 },
            { kind: 'table', rows: [['1', 'a'], ['2', 'b'], ['3', 'c']], x: -700, w: 300, y: 300 }, { kind: 'row', row: ['1', 'a'], x: -700, w: 300, y: -300 }], { state } = await filmOf({ things: things.map((thing) => ({ ...thing, on: 1 })) })
        const lift = (atom: TableAtom) => (atom.atom === 'slab' || atom.atom === 'cells' ? [atom.lift] : atom.atom === 'tiles' ? atom.drops : [])
        for (let n = 30; n < 72; n++) for (const atom of state(n / 30).atoms) for (const up of lift(atom)) expect(up, `${atom.id} at ${(n / 30).toFixed(2)}`).toBeGreaterThanOrEqual(0)
        // It comes from over the table.
        expect(Math.max(...state(1.07).atoms.flatMap(lift))).toBeGreaterThan(40)
    })

    it('lets bars grow, with their values', async () => {
        const { state } = await filmOf({ things: [{ kind: 'bars', id: 'b', on: 1, values: [{ name: 'on', value: 100 }, { name: 'in', value: 50 }] }] }), high = (t: number) => (slabs(state(t).atoms)[0] as { h: number } | undefined)?.h ?? 0
        expect(high(1.4)).toBeGreaterThan(10)
        expect(high(1.4)).toBeLessThan(0.95 * high(3))
        expect(said(state(1.4).atoms)).not.toContain('100')
        expect(said(state(3).atoms)).toContain('100')
    })

    it('draws an arrow from its start', async () => {
        const { state } = await filmOf({ things: [{ kind: 'arrow', from: [-400, 0], to: [400, 0], drawn: 0.5, tip: false }] }), [line] = state(1).atoms
        expect(line).toMatchObject({ atom: 'line', x: -400, tx: 400, part: [0, 0.5] })
    })

    it('leaves out the spaces around a text, in both views', async () => {
        for (const thing of [{ kind: 'block', text: ' cat', num: '1 ' }, { kind: 'plate', text: 'cat ' }, { kind: 'label', text: ' cat ' }, { kind: 'row', row: ['1', ' cat'] }, { kind: 'counter', value: 1, unit: ' ms' }, { kind: 'tower', levels: ['cat '] }, { kind: 'bars', values: [{ name: 'cat ', value: 1 }], unit: ' ' }] as TableThing[]) {
            const list = said(await atoms([thing]))
            expect(list, thing.kind).toEqual(list.map((text) => text.trim()))
        }
        // It is as wide as with no space.
        const [a, b] = [...slabs(await atoms([{ kind: 'block', text: ' cat' }])), ...slabs(await atoms([{ kind: 'block', text: 'cat' }]))]
        expect(a!.w).toBeCloseTo(b!.w, 6)
    })

    it('shows the rows of a wall that are asked for', async () => {
        const { state } = await filmOf({ things: [{ kind: 'many', rows: 50257, at: 3797, cell: (row) => [String(row), `word ${row}`] }] }), [wall] = state(1).atoms
        expect(wall).toMatchObject({ atom: 'many', at: 3797, first: 0, last: 50256 })
        if (wall?.atom === 'many') expect(wall.cell(3797)).toMatchObject({ key: '3797', text: 'word 3797' })
    })

    it('is the same for each order of the frames', async () => {
        const options: TabletopOptions = { things: (_, { row, go, keys }): TableThing[] => [...row(['a', 'b'].map((text) => ({ text, lit: go(1) }))), { kind: 'label', id: 'n', text: keys(0, [1, 5], [2, 9]).toFixed(2) }] }
        const one = (await filmOf(options)).state, two = (await filmOf(options)).state, times = [0.3, 4, 1.2, 2.5], plain = (state: typeof one, time: number) => JSON.stringify(state(time).atoms)
        expect([...times].reverse().map((time) => plain(two, time)).reverse()).toEqual(times.map((time) => plain(one, time)))
        expect(words(one(5).atoms)[0]!.text).toBe('9.00')
        expect(words(one(1.9).atoms)[0]!.text).toBe('5.00')
    })
})

describe('the pictures of a tabletop', () => {
    it('come along, and keep what both have', async () => {
        const { state, table, made } = await filmOf({ pictures: [{ things: [{ kind: 'block', text: 'hero', x: -200 }, { kind: 'label', text: 'old' }] }, { at: 2, by: 'along', things: [{ kind: 'block', text: 'hero', x: 300 }, { kind: 'label', text: 'new' }] }] })
        const ids = (t: number) => [...new Set(state(t).atoms.map(({ of }) => of))].sort()
        expect(ids(1)).toEqual(['hero', 'label:old'])
        expect(ids(2.4)).toEqual(['hero', 'label:new', 'label:old'])
        expect(ids(3.5)).toEqual(['hero', 'label:new'])
        // What both have stays before the camera, also on the way.
        expect([1, 2.5, 4].map((t) => Math.round(table.box('hero', t)!.x))).toEqual([-200, 300, 300])
        expect([state(1.99).place, state(3.5).place]).toEqual([0, 1])
        const left = flatOps((await frameOf(made, 2.5)).ops).flatMap((op) => (op.kind === 'path' && (op.node?.parent as { source?: string } | undefined)?.source === 'old' ? [pathBounds(op.path)!.x - 960] : []))
        expect(Math.min(...left)).toBeLessThan(-300)
    })

    it('come in and out of a thing', async () => {
        const zoom = async (by: 'in' | 'out') => {
            const { state } = await filmOf({ pictures: [{ things: [{ kind: 'block', id: 'door', text: 'door', x: 500 }] }, { at: 2, by, from: 'door', things: [{ kind: 'block', text: 'room' }] }] })
            return [state(2.35).view.zoom, state(2.65).view.zoom, state(2.35).view.x, state(2.35).pose.eye[0]! - state(1).pose.eye[0]!] as const
        }
        const [first, second, x, eye] = await zoom('in'), [back, after] = await zoom('out')
        expect(first).toBeGreaterThan(1.2)
        expect(second).toBeLessThan(0.9)
        expect(x).toBeGreaterThan(100)
        expect(eye).toBeGreaterThan(1)
        expect(back).toBeLessThan(0.9)
        expect(after).toBeGreaterThan(1.1)
    })

    it('put the light and the focus on what is named, in both views', async () => {
        const options: TabletopOptions = { things: [{ kind: 'block', text: 'a', x: -500, y: 200 }, { kind: 'block', text: 'b', x: 500 }], spotlight: [[2, 'a'], [4, null]] }, { state, made } = await filmOf(options)
        expect([1, 3, 5].map((t) => Math.round(state(t).spot.amount))).toEqual([0, 1, 0])
        expect(state(3).spot.box).toMatchObject({ x: -500, y: 200 })
        const light = async (t: number) => Math.max(...flatOps((await frameOf(made, t)).ops).flatMap((op) => (op.kind === 'path' && (op.node?.parent as { source?: string } | undefined)?.source === 'b' ? [op.fillAlpha] : [])))
        expect(await light(3)).toBeLessThan(0.5 * await light(1))
    })

    it('have a light that goes over', () => {
        const at = lightAt(daylight, [[0, 'noon'], [10, 'night']])
        expect(at(0).dark).toBe(daylight.lights['noon']!.dark ?? 0)
        expect(at(10).dark).toBeGreaterThan(at(0).dark)
        expect(at(10).dark).toBeLessThan(at(20).dark)
    })
})

describe('the two views of a tabletop', () => {
    it('have one layout: a place goes back to the table, and the camera from above sees it there', async () => {
        const seen = seenBy((await filmOf({ things: [], camera: { shot: 'wide' } })).state(1).pose)
        for (const [x, y, high] of [[0, 0, 0], [-800, 400, 0], [640, -380, 0.8], [900, -500, 0.2]] as const) {
            const p = onTable(x / 100, -y / 100, high), q = seen([p.x, p.y, high])!
            expect(q.x).toBeCloseTo(x, 3)
            expect(q.y).toBeCloseTo(y, 3)
        }
    })

    it('say where a thing is on their own picture', async () => {
        const things: TableThing[] = [{ kind: 'block', text: 'far', y: -300 }, { kind: 'bars', x: -500, y: 300, h: 300, values: [{ name: 'a', value: 1 }] }], box = async (view: 'flat' | 'solid', shot: TableShotName, id: string) => (await filmOf({ view, things, camera: { shot } })).table.box(id, 1)!
        expect(await box('flat', 'table', 'far')).toMatchObject({ x: 0, y: -300 })
        const wide_ = await box('solid', 'wide', 'far'), chair = await box('solid', 'table', 'far')
        expect(Math.abs(wide_.x)).toBeLessThan(3)
        expect(Math.abs(wide_.y + 300)).toBeLessThan(4)
        // From a chair it is lower in the frame, and smaller.
        expect(chair.y).toBeGreaterThan(-150)
        expect(chair.w).toBeLessThan(wide_.w * 0.9)
        expect((await box('solid', 'table', 'bars.0')).h).toBeGreaterThan(200)
        expect((await filmOf({ view: 'solid', things })).table.box('zebra', 1)).toBeNull()
    })

    it('are chosen by the option, and then by the environment, also in the bundle of a page', async () => {
        const view = async (options: Partial<TabletopOptions>) => { let table: Tabletop; await compileFilm(film({ fps: 30 }, (s: Stage) => { table = tabletop(s, { things: [{ kind: 'block', text: 'a' }], ...options }); s.wait(1) })); return table!.view }
        const bundle = async () => new TextDecoder().decode(await bundleGpuFilm({ file: resolve('catalog/examples/tabletop.ts') } as GpuFilmSource)), before = process.env.VIZMATIC_TABLETOP
        try {
            delete process.env.VIZMATIC_TABLETOP
            expect(await view({})).toBe('solid')
            const solid = await bundle()
            process.env.VIZMATIC_TABLETOP = 'flat'
            expect(await view({})).toBe('flat')
            expect(await view({ view: 'solid' })).toBe('solid')
            const flat = await bundle()
            expect(flat).toMatch(/from"\.\/engine\/stage\.js"/)
            expect(flat.split('"flat"').length).toBe(solid.split('"flat"').length + 1)
        } finally { if (before === undefined) delete process.env.VIZMATIC_TABLETOP; else process.env.VIZMATIC_TABLETOP = before }
    })

    it('draw the words of the flat view as text, at their places, with the font and the colors of the film', async () => {
        const { made } = await filmOf({ things: [{ kind: 'label', text: 'HIM', x: -300, y: 120, size: 80, ink: 'teal' }], camera: { shot: 'wide' } })
        const glyphs = flatOps((await frameOf(made, 1)).ops).flatMap((op) => (op.kind === 'path' && (op.node?.parent as { source?: string } | undefined)?.source === 'HIM' ? [pathBounds(op.path)!] : []))
        expect(glyphs).toHaveLength(3)
        const x0 = Math.min(...glyphs.map((b) => b.x)), x1 = Math.max(...glyphs.map((b) => b.x + b.width)), y0 = Math.min(...glyphs.map((b) => b.y)), y1 = Math.max(...glyphs.map((b) => b.y + b.height))
        expect((x0 + x1) / 2 - 960).toBeCloseTo(-300, -0.5)
        // The middle of a capital is at y.
        expect((y0 + y1) / 2 - 540).toBeCloseTo(120, 0)
        const width = async (font: 'mono' | undefined, own?: 'serif') => { let table: Tabletop; await compileFilm(film({ fps: 30, ...(font ? { font } : {}) }, (s: Stage) => { table = tabletop(s, { view: 'flat', ...(own ? { font: own } : {}), things: [{ kind: 'label', text: 'illicit' }] }); s.wait(1) })); return table!.box('label:illicit', 0.5)!.w }
        expect(await width('mono')).toBeGreaterThan(1.5 * await width(undefined))
        expect(await width('mono', 'serif')).toBeLessThan(await width('mono'))
        const plate = (theme: TabletopOptions['theme']) => filmOf({ things: [{ kind: 'plate', text: '1' }], ...(theme ? { theme } : {}) }).then(async ({ made: one }) => JSON.stringify(flatOps((await frameOf(one, 1)).ops).map((op) => (op.kind === 'path' ? op.fill : 0))))
        expect(await plate('warm')).not.toBe(await plate('signal'))
        expect(await plate(warm)).toBe(await plate('warm'))
    })

    it('are there in their part of a narrated film', async () => {
        const beat = (text: string) => ({ say: text, text, duration: 3, hold: 0.4, words: text.split(' ').map((word, i, all) => ({ text: word, start: i * 3 / all.length, end: (i + 1) * 3 / all.length })) })
        const timing: TimingFile = { draft: true, intro: 0, lead: 0.6, gap: 0.4, tail: 0.5, scenes: ['a', 'b'].map((id) => ({ id, title: id, beats: [beat('one two three')] })) } as unknown as TimingFile, tables: Tabletop[] = [], windows: { from: number; to: number }[] = []
        const part: SceneFunction = (s, c) => { windows.push(c.window); tables.push(tabletop(s, { view: 'flat', things: [{ kind: 'block', text: 'cat' }], on: c.window.from, off: c.window.to })) }
        const made = await compileFilm(narrated({ title: 'T', timing, bloom: 0, sceneFade: 'cut', scenes: { a: part, b: part } })), drawn = async (t: number) => flatOps((await frameOf(made, t)).ops).length > 5
        // The callback can run again, for a font.
        const [first, second] = windows.slice(-2) as [{ from: number; to: number }, { from: number; to: number }], middle = (second.from + second.to) / 2
        expect(second.from).toBeCloseTo(first.to, 6)
        expect(tables.slice(-2).map((table) => table.box('cat', middle) !== null)).toEqual([false, true])
        expect(await Promise.all([first.to - 0.05, first.to + 0.05, middle].map(drawn))).toEqual([true, true, true])
    })

    it('are there from on to off', async () => {
        const { made, table } = await filmOf({ things: (t): TableThing[] => [{ kind: 'block', text: t < 2 ? 'before' : t < 4 ? 'now' : 'after' }], on: 2, off: 4 }), drawn = async (t: number) => flatOps((await frameOf(made, t)).ops).length > 5
        expect(await Promise.all([1, 1.97, 2, 3.9, 4, 5].map(drawn))).toEqual([false, false, true, true, false, false])
        expect([table.box('now', 1), table.box('now', 4.5)]).toEqual([null, null])
        expect(table.box('now', 3)).not.toBeNull()
    })
})

describe('the camera of a tabletop', () => {
    it('has a ring around a bar and its value, at each side of the table', async () => {
        for (const shot of ['table', 'wide'] as const) for (const x of [-560, 0, 560]) {
            const { table } = await filmOf({ view: 'solid', camera: { shot }, things: [{ kind: 'bars', id: 'b', x, y: 320, w: 600, values: [{ name: 'on', value: 61 }, { name: 'in', value: 24 }, { name: 'by', value: 15 }], unit: '%' }, { kind: 'ring', id: 'ring', of: 'b.0' }] })
            const ring = table.box('ring', 1)!, value = table.box('b.value0', 1)!
            expect(Math.abs(ring.x - value.x) + value.w / 2, `${shot} at ${x}`).toBeLessThan(ring.w / 2 - 8)
            expect(ring.y - ring.h / 2, `${shot} at ${x}`).toBeLessThan(value.y - value.h / 2)
        }
    })

    it('looks from a chair by default, with what stands upright in the picture, and has all of the layout in the frame', async () => {
        const seen = seenBy((await filmOf({ things: [{ kind: 'block', text: 'a' }] })).state(1).pose), low = seen([3, 0, 0])!, high = seen([3, 0, 2])!
        expect(low.x).toBeCloseTo(high.x, 6)
        expect(high.y).toBeLessThan(low.y - 100)
        for (const [x, y] of [[-900, 440], [900, 440], [-900, -400], [900, -400]] as const) { const p = onTable(x / 100, -y / 100, 0), q = seen([p.x, p.y, 0])!; expect(Math.abs(q.x)).toBeLessThan(945); expect(Math.abs(q.y)).toBeLessThan(530) }
        // The far edge of the table is over the layout.
        expect(seen([0, 9.4, 0])!.y).toBeLessThan(seen([0, 5, 0])!.y - 60)
    })

    it('goes to a thing, moves the focus, and cuts', async () => {
        const { state } = await filmOf({ things: [{ kind: 'block', text: 'a', x: -500 }, { kind: 'block', text: 'b', x: 500 }], camera: [{ shot: 'wide' }, { at: 1, shot: 'near', of: 'a', seconds: 1 }, { at: 3, shot: 'near', of: 'a', focus: 'b', seconds: 1 }, { at: 5, shot: 'near', of: 'b', seconds: 0 }] })
        const at = (t: number, x: number) => seenBy(state(t).pose)([x / 100, 0, 0])!.x
        expect(at(0.5, -500)).toBeCloseTo(-500, 3)
        expect(Math.abs(at(2.5, -500))).toBeLessThan(5)
        expect(state(1.5).moving).toBe(true)
        expect((state(2.5).pose.focus as readonly number[])[0]).toBeCloseTo(-5, 1)
        expect((state(4.5).pose.focus as readonly number[])[0]).toBeCloseTo(5, 1)
        expect([Math.round(state(4.99).pose.target[0]!), Math.round(state(5.01).pose.target[0]!)]).toEqual([-5, 5])
    })

    it('turns, goes nearer, and goes on', async () => {
        const pose = async (shot: object, t = 1) => (await filmOf({ things: [{ kind: 'block', text: 'a', x: -500 }, { kind: 'block', text: 'b', x: 500 }], camera: { shot: 'near', of: 'a', ...shot } })).state(t).pose, plain = await pose({})
        expect((await pose({ turn: 0.5 })).eye[0]!).toBeGreaterThan(plain.eye[0]! + 5)
        expect((await pose({ zoom: 2 })).lens).toBeCloseTo(plain.lens * 2, 3)
        expect((await pose({ shot: 'table', zoom: 2 })).lens).toBeCloseTo((await pose({ shot: 'table' })).lens * 2, 3)
        expect((await pose({ to: 'b' }, 5)).target[0]!).toBeGreaterThan((await pose({ to: 'b' }, 1)).target[0]! + 3)
    })

    it('sees a pointer at the part that it points at, in each shot', async () => {
        const things: TableThing[] = [
            { kind: 'tower', id: 'stack', x: -300, y: 40, w: 500, levels: ['a', 'b', 'c', 'd'] }, { kind: 'bars', id: 'bars', x: 440, y: 300, w: 400, h: 400, values: [{ name: 'x', value: 4 }, { name: 'y', value: 1 }] }, { kind: 'table', id: 'list', x: 440, y: -220, w: 400, stand: true, rows: [['1', 'cow'], ['2', 'cat'], ['3', 'car']] }, { kind: 'plate', id: 'p', text: '1', x: -800, y: 340 },
            { kind: 'arrow', id: 'up', from: 'p', to: 'stack.3' }, { kind: 'label', id: 'name', text: 'here', x: -800, y: 100, to: 'stack.1' }, { kind: 'arrow', id: 'bar', from: [200, -60], to: 'bars.0' }, { kind: 'arrow', id: 'row', from: [100, -220], to: 'list.2' }, { kind: 'ring', id: 'ring', of: 'stack.2' },
        ]
        for (const shot of ['table', 'wide', 'near', 'low', 'level', 'over'] as const) for (const of of ['stack', 'bars']) {
            const { table } = await filmOf({ view: 'solid', things, camera: { shot, of } }), box = (id: string) => table.box(id, 1)!
            const far = (tip: string, part: string) => { const a = box(tip), b = box(part), k = Math.max(1, b.w / 300); return Math.hypot(Math.max(0, Math.abs(a.x - b.x) - b.w / 2), Math.max(0, Math.abs(a.y - b.y) - b.h / 2)) / k }
            for (const [tip, part] of [['up.tip0', 'stack.3'], ['name.dot', 'stack.1'], ['bar.tip0', 'bars.0'], ['row.tip0', 'list.2']] as const) expect(far(tip, part), `${tip} to ${part} in ${shot} of ${of}`).toBeLessThan(80)
            const ring = box('ring'), level = box('stack.2')
            expect(Math.abs(ring.x - level.x), `ring in ${shot}`).toBeLessThan(0.15 * level.w)
            if (shot !== 'over') expect(Math.abs(ring.y - level.y), `ring in ${shot}`).toBeLessThan(0.9 * level.h)
        }
    })

    it('stops at shots that cannot be', async () => {
        const stops = (camera: unknown, message: RegExp) => expect(filmOf({ things: [{ kind: 'block', text: 'a' }], camera: camera as never }).then(({ state }) => state(1)), String(message)).rejects.toThrow(message)
        await stops({ shot: 'fly' }, /is "fly"\. Give 'table', 'wide'/)
        await stops([{}, { shot: 'near', of: 'a' }], /has no time\. Give when the camera starts/)
        await stops([{}, { at: 1, shot: 'near', of: 'zebra' }], /goes to "zebra", and no such thing is in its picture/)
        await stops([{}, { at: 1, shot: 'near', of: 'a', seconds: 2 }, { at: 2 }], /Give a later time, or a shorter way/)
        await stops([{}, { at: 1, shot: 'near' }], /looks at nothing\. Give of:/)
        await stops({ shot: 'near', of: [] }, /of of shot 0 of picture 0 is an empty list/)
        await stops({ at: 3, shot: 'near', of: 'a' }, /the first shot is there from the start of its picture/)
        await stops({ shot: 'table', to: 'a' }, /goes on to "a" and starts at nothing/)
        await stops({ shot: 'table', zoom: 0 }, /zoom of shot 0 of picture 0 is 0\. Give a factor over 0/)
    })
})

describe('the words of a tabletop', () => {
    const state = (texts: string[], i = 0): State => ({ atoms: texts.map((text, k) => ({ atom: 'words', id: `w${k}`, text, weight: 600, size: 50 })), t: i } as unknown as State)
    const closed = (...states: State[]): Sheets => { const sheets = new Sheets(); states.forEach((one) => sheets.look(one, 1 / 30)); sheets.close(); return sheets }

    it('are on the sheets, and stop where there is no room for them', () => {
        const sheets = closed(state(['cat', 'sat']))
        expect(sheets.index('sat', 600)).toBeGreaterThan(sheets.index('cat', 600))
        expect(() => sheets.index('dog', 600)).toThrow(/the text "dog" comes at a time that the table was not looked at/)
        expect(() => closed(state(Array.from({ length: 257 }, (_, i) => `word ${i}`)))).toThrow(/257 texts of weight 600 come on this table, and a sheet has room for 256/)
    })

    it('are put together where a text runs or is typed, also between two frames', () => {
        const typed = 'the quick brown fox jumps over the lazy dog, and the dog does not see it and goes on', runs = closed(...Array.from({ length: 44 }, (_, i) => state([`${i * 37}`, typed.slice(0, 2 * i + 1)])))
        expect(runs.parts('1234', 600, 'w0')).toEqual(['1', '2', '3', '4'])
        // A frame has each second letter, and what is between them is drawn too.
        const parts = runs.parts('the qu', 600, 'w1')
        expect(parts.map((part) => part.trim()).join('')).toBe('thequ')
        for (const part of parts) expect(runs.has(part.trim(), 600)).toBe(true)
        expect(runs.list(600).length).toBeLessThan(45)
    })

    it('of a wall are those that can be read, and what runs fast takes no room', async () => {
        const wall = async (at: (t: number) => number) => { const { state: of } = await filmOf({ things: (t) => [{ kind: 'many', rows: 1e5, at: at(t), cell: (row) => String(row) }] }), sheets = new Sheets(); for (let n = 0; n < 90; n++) sheets.look(of(n / 30), 1 / 30); sheets.close(); return sheets }
        expect((await wall(() => 3797)).has('3800', 600)).toBe(true)
        const fast = await wall((t) => 3000 * t)
        expect(fast.list(600).length).toBeLessThan(120)
    })

    it('are all there in the solid view at 60 frames a second', async () => {
        // One frame that is between two frames of 30 a second has a text of its own.
        const { made } = await filmOf({ view: 'solid', things: (t) => [{ kind: 'label', id: 'w', text: t > 1.01 && t < 1.03 ? 'zebra' : 'cat' }] }, 3, 60)
        await expect(frameOf(made, 61 / 60)).resolves.toBeDefined()
        const text = 'the quick brown fox jumps over the lazy dog', { made: typed } = await filmOf({ view: 'solid', things: (t) => [{ kind: 'label', id: 'w', text: text.slice(0, Math.max(1, Math.floor((t - 1) * 45))) }] }, 3, 60)
        for (let n = 60; n < 120; n++) await frameOf(typed, (n + 0.3) / 60)
    })

    it('and solids have so much room', async () => {
        const { state: of } = await filmOf({ things: Array.from({ length: MOST + 1 }, (_, i): TableThing => ({ kind: 'plate', id: `p${i}`, text: '1', x: (i % 40) * 20 - 400, y: Math.floor(i / 40) * 20 - 100 })) }), one = of(1)
        expect(() => pack(one, { look, light: lightAt(daylight, undefined)(1), sheets: ANY_WORDS, cap: 0.71, wide: (a, b, c) => wide.wide(a, b, c), near: [one, one, 0], shutter: 1 / 80 })).toThrow(/solids are on the table at 1\.00 s, and it has room for 512/)
    })
})

describe('a tabletop stops', () => {
    const stops = (options: unknown, message: RegExp) => expect(filmOf(options as TabletopOptions).then(async ({ state, made }) => { state(1); await frameOf(made, 1) }), String(message)).rejects.toThrow(message)
    const B = { kind: 'block', text: 'cat', num: '1' }
    it('at options that cannot be, with what to give', async () => {
        await stops({ things: [], wrong: 1 }, /there is no option wrong\. The options are materials, theme, place/)
        await stops({}, /there are no things\. Give things/)
        await stops({ things: [], pictures: [{ things: [] }] }, /there are things and pictures/)
        await stops({ things: [], materials: 'glass' }, /materials is "glass"\. Give 'porcelain', 'letterpress', or one of your own/)
        await stops({ things: [], materials: { name: 'mine' } }, /materials has no font, no body/)
        await stops({ things: [], theme: { name: 'mine', lit: 'teal' } }, /theme has no ink, no paint/)
        await stops({ things: [], place: 'moon' }, /place is "moon"\. Give 'daylight', 'workbench', 'nightHall'/)
        await stops({ things: [], place: { ...daylight, lights: {} } }, /the place has no lights/)
        await stops({ things: [], light: 'midnight' }, /there is no light "midnight" in the place daylight\. The lights are 'noon'/)
        await stops({ things: [], strip: { parts: ['a'] } }, /Give 3 to 5 names/)
        await stops({ things: [], strip: { parts: ['a', ''] } }, /a part of the strip is ""\. Give its name/)
        await stops({ things: [], spotlight: [[3, 'a'], [2, null]] }, /Give times that rise/)
        await stops({ things: [B], spotlight: [[1, 'dog']] }, /the spotlight goes to "dog" at 1\.00 s, and no such thing is there\. The things are cat/)
        await stops({ pictures: [{ things: [B] }], camera: { shot: 'wide' } }, /there is a camera beside pictures/)
        await stops({ pictures: [{ things: [B] }, { at: 2, by: 'cut', title: 'x', things: [B] }] }, /picture 1 has no title\. It has things, camera/)
        await stops({ pictures: [{ things: [B] }, { at: 2, by: 'along', from: 'cat', things: [B] }] }, /picture 1 has from, and it comes by "along", which goes to no thing/)
        await stops({ things: [B], on: 4, off: 3 }, /off is 3, and the table comes at 4 s/)
        await stops({ things: [B], safe: 400 }, /safe is 400\. Give the sides/)
        await stops({ things: [B], samples: 0 }, /samples is 0\. Give a whole number over 0/)
        await stops({ things: [B], depth: -1 }, /depth is -1/)
        expect(() => tabletop({} as Stage, { things: [] })).toThrow(/the first argument is not the stage/)
    })

    it('at things that cannot be, with what to give', async () => {
        const thing = (one: object, message: RegExp, ...before: object[]) => stops({ things: [...before, one] }, message)
        await thing({ kind: 'blok' }, /the kind of a thing is "blok" at \d\.\d\d s\. The kinds are block, plate/)
        await thing({ kind: 'block', txt: 'a' }, /the block has no txt\. It has text, num/)
        await thing({ kind: 'plate', id: 'a', text: '1' }, /two things have the id "a" at \d\.\d\d s/, { kind: 'block', id: 'a' })
        await thing({ kind: 'arrow', from: 'x', to: [0, 0] }, /an arrow goes to "x", and no such thing is there at \d\.\d\d s/)
        await thing({ kind: 'arrow', from: [NaN, 0], to: [0, 0] }, /from of the arrow is \[null,0\] .* Give the id of a thing, or a place/)
        await thing({ ...B, num: 3797 }, /num of the block "cat" is 3797 .* Give a text: String\(value\)/)
        await thing({ kind: 'block', text: 'a', x: NaN }, /x of the block "a" is NaN/)
        await thing({ ...B, come: 'pop' }, /come of the block "cat" is "pop" .* Give 'land', 'fade', 'grow' or 'cut'/)
        await thing({ ...B, on: 4, off: 2 }, /the block "cat" is gone at 2 s, and it comes at 4 s/)
        await thing({ ...B, color: 'colour' }, /color of the block "cat" is "colour" .* Give a color/)
        await thing({ ...B, size: 0 }, /size of the block "cat" is 0 .* Give a number over 0/)
        await thing({ kind: 'bars', values: [{ name: 'a', value: -1 }] }, /Give a name and a value that is not under 0/)
        await thing({ kind: 'bars', values: [{ name: 'a', value: 5 }], max: 4 }, /the value of the bar "a" is 5 .*, and max is 4/)
        await thing({ kind: 'table', rows: [['1']], find: 4 }, /find of the table "table" is 4, and it has 1 rows/)
        await thing({ kind: 'table', rows: [['1', 'a']], head: ['a', 'b', 'c'] }, /has 3 names .* and its rows have 2 cells/)
        await thing({ kind: 'bracket', of: 'cat' }, /of of the bracket is "cat" .* Give a list of ids/, B)
        await thing({ kind: 'tower', levels: ['a', { text: 'b', open: 1 }] }, /Give a text for each level, from below/)
        await thing({ kind: 'many', cell: () => 3 }, /cell \d+ of "many" is 3\. Give a key, or a key and a text/)
        await thing({ kind: 'many', id: 'b', cell: () => 'b' }, /two things are many at \d\.\d\d s, "a" and "b"/, { kind: 'many', id: 'a', cell: () => 'a' })
        await thing({ kind: 'model', stand: true }, /a model cannot stand/)
        await thing({ kind: 'solid', of: 'bell' }, /there is no solid "bell"/)
        await stops({ things: () => undefined }, /things gives undefined at \d\.\d\d s\. Give a list of things/)
        await stops({ things: (_: number, { row }: { row: (cells: unknown[]) => unknown[] }) => row([3]) }, /a cell of a row is 3\. Give a text/)
    })
})

describe('the film of the catalog', () => {
    it('has no finding', async () => {
        const module = await import(resolve('catalog/examples/tabletop.ts')), report = await checkFilm(module.default)
        expect(report.diagnostics.map(({ message }) => message)).toEqual([])
    })
})
