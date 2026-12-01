import { describe, expect, it, vi } from 'vitest'
import { checkFilmFile } from '../src/film-cli'
import { checkFilm, compileFilm, film, flatOps, type Stage } from '../src/stage'
import { GpuPictures } from '../src/stage/gpu-pictures'
import { tabletop, type Tabletop, type TabletopOptions, type TableThing } from '../src/tabletop'

/** What the check says about a table: its findings, and its notes. */
async function check(options: TabletopOptions, seconds = 6): Promise<{ found: string[]; notes: string[] }> {
    const made = await compileFilm(film({ fps: 30, bloom: 0 }, (s: Stage) => { tabletop(s, { view: 'solid', sway: 0, ...options }); s.wait(seconds) })), report = await checkFilm(made, { gpu: false } as never)
    return { found: report.diagnostics.filter(({ code }) => code === 'film.tabletop').map(({ message }) => message), notes: (report.notes ?? []).map(({ message }) => message) }
}
const found = async (options: TabletopOptions, seconds = 6) => (await check(options, seconds)).found
const things = (...list: TableThing[]): TabletopOptions => ({ things: list, camera: { shot: 'wide' } })
const one = (message: RegExp) => [expect.stringMatching(message)]

describe('the guards of a tabletop find nothing', () => {
    const each: TableThing[] = [
        { kind: 'block', text: 'cat', num: '3797' }, { kind: 'plate', text: '3797' }, { kind: 'label', text: 'token' }, { kind: 'label', text: 'token', means: 'a piece of text' }, { kind: 'card', w: 500, h: 160, text: 'a question' }, { kind: 'paper', w: 500, h: 300, text: 'some words of a document' },
        { kind: 'row', row: ['3797', 'cat'] }, { kind: 'table', rows: [['1', 'a'], ['2', 'b']], head: ['id', 'word'], find: 1, found: 1 }, { kind: 'bars', h: 120, values: [{ name: 'on', value: 61 }, { name: 'in', value: 24 }], unit: '%' }, { kind: 'bars', way: 'right', h: 200, w: 400, values: [{ name: 'on', value: 61 }, { name: 'in', value: 24 }], unit: '%' },
        { kind: 'vector', values: [0.8, -0.3, 0.1], digits: 1 }, { kind: 'layer', text: 'attention' }, { kind: 'tower', levels: ['embed', 'layer'] }, { kind: 'store', w: 500, h: 220, text: 'cache' }, { kind: 'model', text: 'AI model' }, { kind: 'counter', value: 1234, unit: 'ms', text: 'time' }, { kind: 'socket', text: '1' }, { kind: 'many', rows: 50, at: 9, cell: (row) => [String(row), 'cat'] }, { kind: 'bracket', w: 400, text: 'three words here' },
    ]
    it('in the defaults of each kind, in both views, wherever it is', async () => {
        for (const view of ['solid', 'flat'] as const) for (const thing of each) for (const y of [-200, 240]) for (const shot of ['table', 'wide'] as const) expect(await found({ view, things: [{ ...thing, y } as TableThing], camera: { shot } }, 2.6), `${thing.kind} at ${y} in ${shot}, ${view}`).toEqual([])
        for (const view of ['solid', 'flat'] as const) expect(await found({ view, things: [{ kind: 'heading', step: 1, text: 'Cut the text' }] })).toEqual([])
    }, 120_000)

    it('in what is on purpose', async () => {
        const films: [string, TabletopOptions][] = [
            ['plates in an open tray', { things: [{ kind: 'model', id: 'm', text: 'AI model', w: 1200, h: 340, open: 1, textAt: [0, 120], y: 40 }, { kind: 'plate', text: '3797', x: -200 }, { kind: 'plate', text: '464', x: 200 }] }],
            ['a label on a card', { things: [{ kind: 'card', id: 'q', w: 1000, h: 320 }, { kind: 'label', text: 'a word', x: 200 }, { kind: 'block', text: 'cat', num: '1', x: -200 }], camera: { shot: 'wide' } }],
            ['a bracket over blocks', { things: [{ kind: 'block', text: 'cat', num: '1', x: -120 }, { kind: 'block', text: 'dog', num: '2', x: 120 }, { kind: 'bracket', of: ['cat', 'dog'], text: 'two tokens' }] }],
            ['a near shot', { things: (_, { row }) => [{ kind: 'heading', text: 'Look here' }, ...row(['The', 'cat', 'sat', 'on', 'it'].map((text, i) => ({ text, num: String(300 + i) })), { y: 60 })], camera: [{}, { at: 2.6, shot: 'near', of: 'sat' }] }],
            ['a text that is typed', { things: (t) => [{ kind: 'label', id: 'w', text: 'a word that is typed'.slice(0, Math.max(1, Math.floor(t * 8))) }], camera: { shot: 'wide' } }],
            ['an arrow under plates', { things: [{ kind: 'arrow', from: [-800, 100], to: [800, 100] }, { kind: 'plate', text: '2012', x: -400, y: 100 }, { kind: 'plate', text: '2014', x: 400, y: 100 }] }],
            ['a ring around a row', { things: [{ kind: 'table', id: 'list', rows: [['1', 'cow'], ['2', 'cat'], ['3', 'car']] }, { kind: 'ring', of: 'list.1' }] }],
            ['a thing that goes over a label', { things: (_, { keys }) => [{ kind: 'label', text: 'passed' }, { kind: 'block', text: 'cat', num: '1', x: keys(-700, [2, 700, 1]) }], camera: { shot: 'wide' } }],
        ]
        for (const [name, options] of films) for (const view of ['solid', 'flat'] as const) expect(await found({ ...options, view }), `${name}, ${view}`).toEqual([])
    })
})

describe('the guards of a tabletop', () => {
    it('find a thing that flashes', async () => {
        expect(await found({ things: (t) => [{ kind: 'block', text: 'a' }, ...(t > 2 && t < 2.07 ? [{ kind: 'card', id: 'late', w: 300, h: 100, y: 300 } as TableThing] : [])], camera: { shot: 'wide' } })).toEqual(one(/"late" is there for 2 frames\. A viewer sees a flash/))
        expect(await found({ things: (t) => (t > 2 && t < 2.05 ? [] : [{ kind: 'block', text: 'a' } as TableThing]), camera: { shot: 'wide' } })).toEqual(one(/"a" is gone for 1 frame, and then it is back/))
    })

    it('find a text that is too small, and note one that a shot makes small', async () => {
        expect(await found(things({ kind: 'label', text: 'small words', size: 30 }))).toEqual(one(/"small words" of a label is (29|30) px at the most, and 44 px is the least/))
        expect(await found(things({ kind: 'plate', text: '12', size: 24 }))).toEqual(one(/"12" of a plate is 2[34] px at the most, and 30 px is the least/))
        expect(await check({ things: [{ kind: 'label', text: 'far away', size: 46, y: -300 }] })).toEqual({ found: [], notes: one(/"far away" of a label has 46 px, and this camera shows it with 3\d px/) })
        expect((await check({ things: [{ kind: 'vector', values: [0.1, 0.2, 0.3], digits: 1, y: -200 }] })).notes).toHaveLength(1)
        // What a shot makes as small as that is no note.
        expect(await found({ things: [{ kind: 'label', text: 'too far', size: 44 }], camera: { shot: 'table', zoom: 0.75 } })).toEqual(one(/"too far" of a label is 2\d px at the most/))
        // A near shot makes a small one large.
        expect(await found({ things: [{ kind: 'label', text: 'small', size: 30 }], camera: { shot: 'near', of: 'label:small' } })).toEqual([])
    })

    it('find a text that is there for too short a time, one time for each thing', async () => {
        expect(await found(things({ kind: 'block', text: 'a', y: -200 }, { kind: 'label', text: 'too short', on: 2, off: 3 }))).toEqual(one(/The label "too short" can be read for 1\.\d* s\. A viewer needs 2 s/))
        expect(await found({ things: (t) => [{ kind: 'label', id: 'w', text: ['cat', 'dog', 'cow'][Math.floor(t * 2) % 3]! }], camera: { shot: 'wide' } })).toEqual(one(/"cat" can be read for 0\.5 s, and so can \d+ other texts of it/))
        // The camera is on its way for two of the three seconds.
        expect(await found({ things: [{ kind: 'block', text: 'a', x: -600, y: 200 }, { kind: 'block', text: 'b', x: 600, y: -200 }, { kind: 'label', text: 'in a move', x: -600, y: 340, on: 1, off: 4 }], camera: [{ shot: 'wide' }, { at: 1, shot: 'macro', of: 'b', seconds: 1 }, { at: 3.4, shot: 'wide', seconds: 1 }] })).toEqual(one(/"in a move" can be read for [01](\.\d+)? s, and it is there for 3\.\d* s: in the rest of the time the camera moves fast/))
        // It moves, or it is out of focus, for all of its time.
        expect(await found({ things: (t) => [{ kind: 'label', id: 'w', text: 'it runs', x: 300 * t - 750 }], camera: { shot: 'wide' } }, 5)).toContainEqual(expect.stringMatching(/"it runs" can be read for [01]/))
        expect(await found({ things: [{ kind: 'block', text: 'a', y: 300 }, { kind: 'label', text: 'not sharp', y: -20, size: 90 }], camera: { shot: 'low', of: [0, 100], focus: 'a', open: 4 } })).toContainEqual(expect.stringMatching(/"not sharp" can be read for 0 s/))
        // What comes before the table and after it is not judged.
        const label: TableThing = { kind: 'label', text: 'at the edge', on: 4.4, off: 9, y: 100 }
        expect(await found({ ...things({ kind: 'block', text: 'a', y: -200 }, label), off: 5 }, 8)).toEqual([])
        expect(await found({ ...things({ kind: 'block', text: 'a', y: -200 }, { kind: 'label', text: 'before', on: 0.2, off: 1 }), on: 3 }, 8)).toEqual([])
    })

    it('find too many words', async () => {
        expect(await found(things({ kind: 'label', text: 'token', means: 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen' }))).toEqual(one(/has 15 words\. Say it in 14 words or fewer/))
        expect(await found(things({ kind: 'label', text: 'one two three four five six seven', y: -200 }, { kind: 'label', text: 'eight nine ten eleven twelve thirteen', y: 200 }))).toEqual(one(/^13 words of text are on the picture at one time/))
    })

    it('find texts on each other, also of one thing', async () => {
        expect(await found(things({ kind: 'label', text: 'over here' }, { kind: 'label', id: 'two', text: 'and here too', y: 8 }))).toEqual(one(/The texts "over here" and "and here too" are on each other/))
        expect(await found(things({ kind: 'bars', w: 500, y: 200, values: ['strawberry', 'raspberry'].map((name) => ({ name, value: 1 })) }))).toEqual(one(/The texts "strawberry" and "raspberry" are on each other/))
        expect(await found(things({ kind: 'table', rows: [['1', 'incomprehensible', 'understanding', 'of it']] }))).toContainEqual(expect.stringMatching(/"incomprehensible" and "understanding" are on each other/))
    })

    it('find a text that is wider than what it is on', async () => {
        for (const thing of [{ kind: 'row', row: ['1', 'a text that is too long for the row'], w: 500, x: -300 }, { kind: 'card', w: 300, h: 120, text: 'incomprehensibilities' }, { kind: 'layer', w: 200, text: 'normalization' }, { kind: 'paper', w: 220, h: 200, text: 'incomprehensible' }, { kind: 'plate', w: 60, text: '151,669' }] as TableThing[]) expect(await found(things(thing)), thing.kind).toContainEqual(expect.stringMatching(/is \d+ px wider than the room that it has/))
    })

    it('find a text that is under something, or is crossed', async () => {
        const label: TableThing = { kind: 'label', text: 'hidden words' }, over: TableThing[] = [{ kind: 'block', text: '', w: 500, size: 150 }, { kind: 'tiles', n: 60, cols: 10, tone: () => 'body' }, { kind: 'vector', values: [1, 1, 1, 1, 1] }, { kind: 'many', rows: 9, at: 3, cell: (row) => String(row) }, { kind: 'model', w: 700, h: 200 }]
        for (const thing of over) expect(await found(things({ ...label, layer: -1 }, thing)), thing.kind).toContainEqual(expect.stringMatching(/covers the text "hidden words"/))
        // A digit that is hidden is another number.
        expect(await found(things({ kind: 'plate', id: 'a', text: '2017', w: 220, x: 0 }, { kind: 'plate', id: 'b', text: '2018', w: 220, x: 160 }))).toContainEqual(expect.stringMatching(/"b" covers the text "2017" of "a"/))
        // Two things of one height: the later one is drawn.
        for (const under of [{ kind: 'counter', value: 50257 }, { kind: 'vector', values: [0.8, -0.3, 0.1], digits: 1 }] as TableThing[]) expect(await found(things(under, { kind: 'many', rows: 40, at: 5, w: 700, cell: (row) => String(row) })), under.kind).toContainEqual(expect.stringMatching(/"many" covers the text/))
        // Tiles that are not there cover nothing.
        expect(await found(things(label, { kind: 'tiles', n: 60, cols: 10, tone: () => 'none' }))).toEqual([])
        expect(await found(things(label, { kind: 'arrow', from: [-400, 0], to: [400, 0] }))).toEqual(one(/goes through the text "hidden words" .* Let it go another way/))
        expect(await found({ things: [{ kind: 'card', w: 500, h: 110, text: 'hidden words', y: -80 }, { kind: 'block', text: 'tall', size: 150, y: 60 }] })).toContainEqual(expect.stringMatching(/"tall" covers the text "hidden words"/))
        expect((await check({ things: [{ kind: 'plate', id: 'a', text: '1', x: -500 }, { kind: 'plate', id: 'b', text: '2', x: 500 }, { kind: 'label', text: 'hidden words', y: -60 }, { kind: 'beam', from: 'a', to: 'b', bend: 0 }], camera: { shot: 'wide' } })).notes).toEqual(one(/goes through the text "hidden words" .* Look if it can be read/))
    })

    it('find a text that the frame cuts, at each side, and know the safe area of the film', async () => {
        const at = (x: number, y: number) => things({ kind: 'label', text: 'near the edge', x, y })
        for (const [x, y, side] of [[-840, 0, 'to the left'], [840, 0, 'to the right'], [0, -520, 'up'], [0, 470, 'down']] as const) expect(await found(at(x, y)), side).toEqual(one(new RegExp(`goes out of the part of the frame that can be read, \\d+ px ${side}`)))
        expect(await found(at(300, 0))).toEqual([])
        // Each view judges its own picture: from a chair, what is far is lower in the frame.
        expect(await found({ ...at(0, -500), view: 'flat', camera: {} })).toEqual(one(/px up/))
        expect(await found({ ...at(0, -500), camera: {} })).toEqual([])
        expect(await found({ ...at(300, 0), safe: { side: 400 } })).toEqual(one(/\d+ px to the right/))
        expect(await found({ ...at(0, 440), safe: { bottom: 530 } })).toEqual([])
    })

    it('find a character that the font does not have', async () => {
        expect(await found(things({ kind: 'label', text: 'a 🧀' }, { kind: 'block', text: 'fine é', y: -200 }))).toEqual(one(/has "🧀", which the font sans does not have/))
    })
})

describe('the picture of a tabletop in a check of the command line', () => {
    it('is looked at, and its findings and notes are in the report', async () => {
        // A picture of one gray, and no browser.
        const frame = vi.spyOn(GpuPictures.prototype, 'frame').mockImplementation(async (made) => ({ ...made, ops: flatOps(made.ops).map((op) => (op.kind === 'image' ? { ...op, image: { ...op.image, pixels: { width: 960, height: 540, data: new Uint8ClampedArray(960 * 540 * 4).fill(200) } } } : op)) as typeof made.ops }))
        try {
            const pale = film({ fps: 30, bloom: 0 }, (s: Stage) => { tabletop(s, { view: 'solid', sway: 0, ...things({ kind: 'label', text: 'can you read it' }, { kind: 'plate', text: '1', y: 200 }) }); s.wait(3) })
            const [report] = await checkFilmFile('pale.ts', async () => ({ default: pale }), [])
            expect(frame).toHaveBeenCalled()
            expect(report!.diagnostics.filter(({ code }) => code === 'film.tabletop')).toEqual([expect.objectContaining({ severity: 'error', message: expect.stringMatching(/"can you read it" .* too little contrast/) as string })])
            // There are too few pixels of it to be sure.
            expect(report!.notes).toContainEqual(expect.objectContaining({ message: expect.stringMatching(/"1" .* too little contrast/) as string }))
            expect(report!.ok).toBe(false)
        } finally { frame.mockRestore() }
    })
})

describe('the picture of a tabletop', () => {
    /** The table, and what it says about a picture of one gray with print of another one. */
    async function looked(options: TabletopOptions, ground: number, ink: number, seconds = 6, every = 5) {
        let table: Tabletop
        await compileFilm(film({ fps: 30, bloom: 0 }, (s: Stage) => { table = tabletop(s, { view: 'solid', sway: 0, ...options }); s.wait(seconds) }))
        const look = table!.node.children[0]!.children[0]!.data['looks'] as { times(seconds: number): number[]; at(time: number, pixels: object): { message: string }[] }, width = 960, height = 540, data = new Uint8Array(width * height * 4)
        for (let i = 0; i < width * height; i++) data.fill((i % every === 0 ? ink : ground), i * 4, i * 4 + 3)
        return { times: look.times(seconds), at: (time: number) => look.at(time, { width, height, data }).map(({ message }) => message) }
    }
    const pair: TabletopOptions = { things: [{ kind: 'block', text: 'cat', x: -400 }, { kind: 'block', text: 'dog', x: 400 }], camera: { shot: 'wide' } }

    it('has enough contrast, or it is a finding', async () => {
        // 4 : 1, and 5 : 1.
        expect((await looked(pair, 255, 130)).at(1)).toEqual([expect.stringMatching(/"cat" .* too little contrast .* measured on the picture: 3\.\d+, and 4\.5 is the least/), expect.stringMatching(/"dog"/)])
        expect((await looked(pair, 255, 100)).at(1)).toEqual([])
        // A few dark pixels are thin letters of a dark ink. Of a pale one, they are the sides and the shadows of its letters.
        const label = (ink: string) => looked(things({ kind: 'label', text: 'read it', ink }), 255, 60, 6, 23).then(({ at }) => at(1))
        expect(await label('#1b1e23')).toEqual([])
        expect(await label('#c4bfb6')).toEqual(one(/"read it" .* too little contrast/))
        // What the light is not on is dark on purpose.
        expect((await looked({ ...pair, spotlight: [[0.2, 'cat']] }, 255, 130)).at(3)).toEqual(one(/"cat"/))
    })

    it('is looked at while a text is there, at each half second', async () => {
        const { times } = await looked({ ...things({ kind: 'label', text: 'late', on: 11, off: 15 }, { kind: 'label', text: 'brief', y: 200, on: 20.3, off: 20.7 }), light: [[0, 'noon'], [30, 'gold']] }, 255, 0, 60), within = (a: number, b: number) => times.filter((t) => t >= a && t < b)
        expect(within(11.4, 14.8).length).toBeGreaterThan(0)
        expect(within(20.45, 20.74).length).toBeGreaterThan(0)
        // The light changes, so each half second is another picture.
        expect(within(29, 31).length).toBeGreaterThan(3)
        // Where nothing changes, one look is enough.
        expect(within(40, 58).length).toBeLessThan(2)
    })
})
