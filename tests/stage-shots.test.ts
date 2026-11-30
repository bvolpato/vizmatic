import { afterEach, describe, expect, it, vi } from 'vitest'
import { Box, checkFilm, circle, clockOf, compileFilm, dynamic, fadeIn, film, group, isSuspend, mesh3d, narrated, narration, part3d, place, rect, shader, shots, solid3d, text, type CompiledFilm, type ImageOp, type NarratedOptions, type Node, type PathOp, type SceneClock, type Solid3D, type Stage, type TimingFile, Value } from '../src/stage'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseFilmArgs, runFilmCommand } from '../src/film-cli'
import { renderFilmFrame, renderFilmSheet } from '../src/stage/export'
import { frameContent } from '../src/stage/gpu-wire'
import { getColorTokens } from '../src/stage/color'
import { clock } from '../src/stage/track'

const word = (text: string, start: number) => ({ text, start, end: start + 0.3 })
const timing: TimingFile = {
    intro: 0, lead: 1, gap: 0.5, tail: 0.5,
    scenes: [
        { id: 'one', beats: [{ say: 'The bell rings and the bell falls', duration: 4, words: [word('The', 0.1), word('bell', 0.5), word('rings', 1), word('and', 1.5), word('the', 2), word('bell', 2.4), word('falls', 3)] }] },
        { id: 'two', beats: [{ say: 'It is quiet now', duration: 3, hold: 0.5, words: [word('It', 0.1), word('is', 0.6), word('quiet', 1.2), word('now', 2)] }] },
    ],
}
/** The fill colors in a frame, from back to front. */
const colors = (compiled: CompiledFilm, time: number) => compiled.frame(time).ops.filter((op): op is PathOp => op.kind === 'path' && op.fillAlpha > 0.5).map((op) => (op.fill as unknown as number[]).slice(0, 3).join())
const RED = '255,0,0', GREEN = '0,255,0', BLUE = '0,0,255', WHITE = '255,255,255'
const full = (fill: string) => rect(1920, 1080, { fill, stroke: null })
const compile = (scenes: NarratedOptions['scenes'], options: Partial<NarratedOptions> = {}) => compileFilm(narrated({ fps: 10, timing, intro: false, firstSceneTransition: 'cut', lastSceneTransition: 'cut', sceneFade: 'cut', scenes, ...options }))
const nothing = () => {}

afterEach(() => { vi.restoreAllMocks(); delete process.env['VIZMATIC_SCENES'] })

describe('shots in a film', () => {
    it('are on the stage one after the other, with a cut on a frame', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            shots(s, [[1, () => full('#f00')], [2.02, () => [full('#0f0'), circle(9, { fill: '#fff', stroke: null })], 'the circle'], [3, () => full('#00f')]], { end: 4 })
            s.wait(5)
        }))
        expect([0.9, 1, 2, 2.05].map((t) => colors(compiled, t))).toEqual([[], [RED], [RED], [RED]])
        // The cut is at the first frame at its time or after it.
        expect([2.1, 3, 3.9, 4].map((t) => colors(compiled, t))).toEqual([[GREEN, WHITE], [BLUE], [BLUE], []])
        // The sum of a time of the voice can be a little over a frame, and it is that frame.
        const sum = await compileFilm(film({ fps: 10 }, (s) => { shots(s, [[0, () => full('#f00')], [0.1 * 3, () => full('#0f0')]], { end: 1 }) }))
        expect(sum.shots[1]!.start).toBe(0.3)
        // A shot that is clear all the time is made before a render too.
        const clear = await compileFilm(film({ fps: 10 }, (s) => { shots(s, [[0, () => full('#f00')]], { end: 1 }); s.root.children[0]!.opacity(0) }))
        await clear.prepare()
        expect(clear.stage.shotNodes[0]!.made).toBe(true)
        // A copy of a shot has what the shot shows, also when no frame asked for it.
        const fresh = await compileFilm(film({ fps: 10 }, (s) => { shots(s, [[0, () => full('#f00')]]); s.wait(1) }))
        expect(fresh.stage.shotNodes[0]!.clone().children).toHaveLength(1)
        // The frames of a part of a movie have times of their own, and the sum can be a little under the time of the cut.
        expect([2.1 - 1e-12, 3 - 1e-12].map((t) => colors(compiled, t))).toEqual([[GREEN, WHITE], [BLUE]])
        expect(compiled.shots).toEqual([{ name: 'shot 1', start: 1, end: 2.1 }, { name: 'the circle', start: 2.1, end: 3 }, { name: 'shot 3', start: 3, end: 4 }])
    })

    it('are made when a frame needs them, one time, and are the same for each order of the frames', async () => {
        const made: string[] = []
        const build = film({ fps: 10 }, (s) => {
            shots(s, (['#f00', '#0f0', '#00f'] as const).map((fill, k) => [k, () => { made.push(`${fill} at ${s.time}`); return full(fill) }] as const))
            // What is drawn over a shot that is made now is drawn as in each other frame.
            s.add(dynamic(() => { expect(clock.mode).toBe('render'); return circle(9, { fill: '#fff', stroke: null }) }))
            s.wait(3)
        })
        const compiled = await compileFilm(build)
        expect(made).toEqual([])
        const picked = [2.5, 0.5, 2.6, 1.5].map((t) => colors(compiled, t))
        expect(picked).toEqual([[BLUE, WHITE], [RED, WHITE], [BLUE, WHITE], [GREEN, WHITE]])
        // The function of a shot runs at the start of the shot.
        expect(made).toEqual(['#00f at 2', '#f00 at 0', '#0f0 at 1'])
        await compiled.prepare()
        expect(made).toHaveLength(3)
        // A render makes what it shows, and no more.
        made.length = 0
        const again = await compileFilm(build)
        await again.prepare({ from: 1.2, to: 1.8 })
        await again.prepare([1.9])
        expect(made).toEqual(['#0f0 at 1'])
    })

    it('wait for a font, and for who draws the picture', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            shots(s, [[0, () => full('#f00')], [1, () => [solid3d({ eye: [0, -5, 1], target: [0, 0, 0] }).add(part3d(mesh3d.ball(1), { color: '#888' })), text('late', { font: 'chalk' as never })]]].map((one) => one as never))
            s.wait(2)
        }))
        // A shot that is not made can have a picture of a GPU.
        expect(compiled.drawsOnGpu).toBe(true)
        expect(compiled.stage.solids.scenes).toHaveLength(0)
        const error = await compiled.prepare().catch((caught: unknown) => caught)
        expect(isSuspend(error)).toBe(false)
        // The scene of an attempt that failed is not in the list.
        expect((error as Error).message).toContain('shots: the shot "shot 2": ')
        expect(compiled.stage.solids.scenes).toHaveLength(0)
    })

    it('give scenes of solids the same numbers for each order of the frames, as the processes of one movie need', async () => {
        const ball = () => solid3d({ eye: [0, -5, 1], target: [0, 0, 0] }).add(part3d(mesh3d.ball(1), { color: '#888' }))
        const build = film({ width: 200, height: 100, fps: 10 }, (s) => { shots(s, [[0, () => [ball(), ball()]], [1, () => ball()], [2, () => ball()]]); s.wait(3) })
        const content = async (order: readonly number[]) => { const compiled = await compileFilm(build); return new Map(order.map((t) => [t, Buffer.from(frameContent({ frames: [compiled.frame(t)], width: 200, height: 100, dither: false })).toString('base64')])) }
        const [forward, back] = [await content([0, 1, 2]), await content([2, 1, 0])]
        for (const t of [0, 1, 2]) expect(back.get(t)).toBe(forward.get(t))
        expect(forward.get(1)).not.toBe(forward.get(2))
    })

    it('have nothing of the timeline in their functions, and nodes of their own', async () => {
        const run = (list: (s: Stage) => Parameters<typeof shots>[1]) => compileFilm(film({ fps: 10 }, (s) => { shots(s, list(s)); s.wait(3) })).then((compiled) => compiled.prepare())
        await expect(run((s) => [[0, () => { const node = full('#f00'); s.at(1, nothing); return node }]])).rejects.toThrow('shots: the shot "shot 1" calls the stage while its nodes are made')
        await expect(run(() => [[0, () => undefined as never]])).rejects.toThrow('shots: the shot "shot 1": what it shows is undefined. Give a node')
        await expect(run(() => [[0, () => []]])).rejects.toThrow('the shot "shot 1" shows no node')
        await expect(run((s) => { const there = s.add(full('#f00')); return [[0, () => there]] })).rejects.toThrow('is on the stage already')
        await expect(run(() => [[2, () => full('#f00')], [2.04, () => full('#f00')], [2.06, () => full('#f00')]])).rejects.toThrow('the shot "shot 3" starts at 2.06 s, and the shot before it, "shot 2", at 2.04 s. Give times that rise')
        // A frame would depend on the frames before it.
        const changes: ((head: Node, solids: Solid3D) => unknown)[] = [(head) => head.fill('#000'), (head) => head.tween('x', 5, 0, 1, null), (head) => head.add(circle(2)), (head) => group(head), (_head, solids) => solids.add(part3d(mesh3d.ball(1), { color: '#888' }))]
        for (const change of changes) {
            const found = run((s) => {
                const head = s.add(circle(9, { fill: '#fff' })), solids = s.add(solid3d({ eye: [0, -5, 1], target: [0, 0, 0] }))
                return [[0, () => { change(head, solids); return full('#f00') }]]
            })
            await expect(found).rejects.toThrow(/shots: the shot "shot 1" changes .*on the stage while its nodes are made/)
        }
        await expect(run((s) => { const value = s.value(0); return [[0, () => { value.set(1); return full('#f00') }]] })).rejects.toThrow('changes a value of the timeline while its nodes are made')
        // A value that the function makes is its own.
        await run(() => [[0, () => full(new Value(0).set(1).value === 1 ? '#f00' : 'no color')]])
        const kept: Value[] = []
        await expect(run(() => [[0, () => { kept.push(new Value(0)); return full('#f00') }], [1, () => { kept[0]!.set(1); return full('#0f0') }]])).rejects.toThrow('shot "shot 2" changes a value of the timeline')
        await expect(run(() => [['the bell' as never, () => full('#f00')]])).rejects.toThrow('the time of shot 0 is "the bell". Give seconds')
        // Nodes in place of a function are there from the start, so a play can move them.
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const moved = full('#f00')
            shots(s, [[0, moved], [1, full('#0f0')]])
            s.at(0.5, () => s.play({ label: 'fill', duration: 0, schedule: () => moved.fill('#00f') }))
            s.wait(2)
        }))
        expect([0.2, 0.7, 1.2].map((t) => colors(compiled, t))).toEqual([[RED], [BLUE], [GREEN]])
    })

    it('stop the film when no frame shows them, and stay in its last picture when they end with it', async () => {
        const run = (list: Parameters<typeof shots>[1], end?: number, wait = 0) => compileFilm(film({ fps: 10 }, (s) => { shots(s, list, end === undefined ? {} : { end }); if (wait) s.at(0, () => s.wait(wait)) }))
        await expect(run([[0, () => full('#f00')], [3, () => full('#0f0')]])).rejects.toThrow('shots: the shot "shot 2" starts at 3 s, and the film ends at 3 s, so no frame shows it. Say how long it stays: give the end of the last shot, such as { end: 6 }, or wait after the list with s.wait(3)')
        // A film has one frame at least, so one shot is a still.
        const still = await run([[0, () => full('#f00')]])
        expect([colors(still, 0), still.frameCount, still.shots]).toEqual([[RED], 1, [{ name: 'shot 1', start: 0, end: 0.1 }]])
        await expect(run([[0.1, () => full('#f00')]])).rejects.toThrow('so no frame shows it')
        await expect(run([[0, () => full('#f00')], [3, full('#0f0')]], undefined, 3.04)).rejects.toThrow('so no frame shows it')
        const whole = await run([[0, () => full('#f00')], [3, () => full('#0f0')]], 4)
        expect([3.9, 4].map((t) => colors(whole, t))).toEqual([[GREEN], [GREEN]])
        expect(whole.shots.at(-1)).toMatchObject({ start: 3, end: 4 })
        expect(colors(await run([[0, () => full('#f00')]], 4, 6), 4)).toEqual([])
        // The stage has no such call, and says what to write.
        await expect(compileFilm(film((s) => { s.shots([[0, () => full('#f00')]]) }))).rejects.toThrow('s.shots: cuts are a function that takes the stage')
    })

    it('that are given as nodes come at their time, so a play that starts there does not flash', async () => {
        const compiled = await compileFilm(film({ fps: 30 }, (s) => { const near = full('#0f0'); shots(s, [[0, full('#f00')], [4.2, near]], { end: 6 }); s.at(4.2, () => s.play(fadeIn(near))) }))
        // The time of frame 123 of a part from 0.1 s is a little under 4.2 s.
        expect(colors(compiled, 0.1 + 123 / 30)).toEqual([RED])
        expect(colors(compiled, 4.2)).toEqual([])
    })

    it('keep the rule of the layout: what is off the frame stops the film', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => { const room = new Box(-900, -500, 1800, 1000); s.add(place(circle(20, { fill: '#fff' }), room)); shots(s, [[0, () => place(circle(50, { fill: '#f00' }), room).shift(3000, 0)]]); s.wait(1) }))
        expect(() => compiled.frame(0.5)).toThrow('off the frame at the right')
    })
})

describe('shots of a narrated scene', () => {
    it('cut on times and on spoken phrases, and take over from the scene before', async () => {
        let two: SceneClock | undefined
        const compiled = await compile({
            one: (_s, c) => { c.shots([[0, () => full('#f00')], ['rings', () => full('#0f0')], [c.cue('falls'), () => full('#00f'), 'the fall']]) },
            two: (_s, c) => { two = c; c.shots([[c.start - 0.3, () => full('#0f0')], [c.start + 2, () => full('#f00')]]) },
        })
        // Words at 2 and 4 seconds: the cut is 0.15 seconds before each one, on a frame.
        expect(compiled.shots.map(({ name, start, end, scene }) => [name, start, end, scene])).toEqual([
            ['one 1', 0, 1.9, 'one'], ['rings', 1.9, 3.9, 'one'], ['the fall', 3.9, two!.cuts.from, 'one'], ['two 1', two!.cuts.from, 7.5, 'two'], ['two 2', 7.5, compiled.duration, 'two'],
        ])
        // One picture in each frame of the film, and none without one.
        for (let k = 0; k < compiled.frameCount; k++) expect(colors(compiled, k / 10)).toHaveLength(1)
        expect(two!.cuts.from).toBeCloseTo(4.9, 9)
    })

    it('are cuts in a film whose scenes fade, and what is over them fades as it does there', async () => {
        for (const sceneFade of ['marks', 'picture'] as const) {
            const compiled = await compile({
                one: (s, c) => { c.shots([[0, () => full('#f00')], ['falls', () => full('#0f0')]]); s.add(circle(9, { fill: '#fff', stroke: null })) },
                two: (_s, c) => { c.shots([[0, () => full('#00f')]]) },
            }, { sceneFade, fps: 20, firstSceneTransition: 'fade', lastSceneTransition: 'fade' })
            const alphas = (t: number) => compiled.frame(t).ops.flatMap((op) => (op.kind === 'layer' ? [] : [op as PathOp])).map((op) => op.fillAlpha)
            // The film fades in, and then each frame has one whole picture to the end of the last shot.
            expect(Math.max(...alphas(0.05), 0)).toBeLessThan(0.5)
            const first = compiled.frame(0.4).ops
            expect(first.length).toBeGreaterThan(0)
            for (let t = 0.5; t < compiled.duration - 0.6; t += 0.1) {
                const ops = compiled.frame(Math.round(t * 10) / 10).ops.filter((op): op is PathOp => op.kind === 'path' && op.fillAlpha === 1 && (op.path[0]?.p.length ?? 0) < 40)
                expect(ops, `${sceneFade} ${t}`).toHaveLength(1)
            }
            expect(compiled.frame(compiled.duration).ops.every((op) => op.kind !== 'path' || op.fillAlpha < 0.1)).toBe(true)
        }
    })

    it('take over from one another with no shell too, and the last one stays', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const voice = narration(s, timing)
            voice.scene('one').shots([[0, () => full('#f00')], ['falls', () => full('#0f0')]])
            voice.scene('two').shots([[0, () => full('#00f')]])
            s.wait(12)
        }))
        expect([0, 3.8, 3.9, 4.9, 5, 11.9].map((t) => colors(compiled, t))).toEqual([[RED], [RED], [GREEN], [GREEN], [BLUE], [BLUE]])
        expect(compiled.shots.at(-1)).toEqual({ name: 'two 1', start: 5, end: 12, scene: 'two' })
        // A film can take a shot away before its end.
        const ends = await compileFilm(film({ fps: 10 }, (s) => { shots(s, [[0, () => full('#f00')]]); s.at(1.25, () => s.remove(...s.root.children)); s.wait(3) }))
        expect(ends.shots).toEqual([{ name: 'shot 1', start: 0, end: 1.25 }])
    })

    it('are made before the first frame of a render, and a fault in one stops it there', async () => {
        const ball = () => solid3d({ eye: [0, -5, 1], target: [0, 0, 0] }).add(part3d(mesh3d.ball(1), { color: '#888' }))
        // In a film that fades in, the first shot is clear at its start.
        const faded = await compile({ one: (_s, c) => { c.shots([[0, ball], ['falls', () => full('#0f0')]]) }, two: (_s, c) => { c.shots([[0, () => full('#00f')]]) } }, { sceneFade: 'marks', firstSceneTransition: 'fade' })
        await faded.prepare()
        expect(faded.stage.shotNodes.map(({ made }) => made)).toEqual([true, true, true])
        expect(faded.stage.solids.scenes).toHaveLength(1)
        expect(faded.drawsOnGpu).toBe(true)
        const folder = await mkdtemp(join(tmpdir(), 'vizmatic-shots-'))
        try {
            // Who draws the solids is known before the frame, also when only a shot has them.
            const still = await compileFilm(film({ width: 64, height: 36, fps: 10 }, (s) => { shots(s, [[0, () => full('#f00')], [1, ball]], { end: 2 }) }), { solids: 'cpu' })
            await renderFilmFrame(still, 1.5, join(folder, 'ball.png'))
            expect(still.stage.solids.reason).toBe('the CPU draws the solids, as you asked')
            // A command makes each shot that it shows before it writes anything.
            const build = film({ width: 64, height: 36, fps: 10 }, (s) => { shots(s, [[0, () => full('#f00')], [1, () => { throw new Error('a fault') }]], { end: 2 }) })
            const command = (...words: string[]) => runFilmCommand(parseFilmArgs(['cuts.ts', '--out', join(folder, 'out'), '--width', '64', '--json', ...words]), ['cuts.ts'], new Map(), async () => ({ default: build }))
            await expect(command('--frame', '0.5,1.5')).rejects.toThrow('shots: the shot "shot 2": a fault')
            expect(await readdir(join(folder, 'out'))).toEqual([])
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('have a still of each with --every shot, and their names on a contact sheet and in the manifest', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'vizmatic-shots-'))
        vi.spyOn(process.stdout, 'write').mockReturnValue(true)
        try {
            const build = (name: string) => film({ width: 64, height: 36, fps: 10 }, (s) => { shots(s, [[0, () => full('#f00')], [1, () => full('#0f0'), name]], { end: 3 }) })
            const command = (out: string, definition: ReturnType<typeof build>, ...words: string[]) => runFilmCommand(parseFilmArgs(['cuts.ts', '--out', join(folder, out), '--json', ...words]), ['cuts.ts'], new Map(), async () => ({ default: definition }))
            await command('a', build('the bell'), '--every', 'shot', '--width', '64')
            expect((await readdir(join(folder, 'a'))).filter((name) => name.endsWith('.png')).sort()).toEqual(['cuts_t000.500.png', 'cuts_t002.000.png'])
            expect(JSON.parse(await readFile(join(folder, 'a', 'film-manifest.json'), 'utf8')).films[0].shots).toEqual([{ name: 'shot 1', start: 0, end: 1 }, { name: 'the bell', start: 1, end: 3 }])
            const sheet = async (name: string) => { await renderFilmSheet(build(name), [0.5, 2], join(folder, 'sheet.png'), { width: 240 }); return (await readFile(join(folder, 'sheet.png'))).toString('base64') }
            expect(await sheet('the bell')).toBe(await sheet('the bell'))
            expect(await sheet('the hall')).not.toBe(await sheet('the bell'))
            await expect(command('b', film({ fps: 10 }, (s) => { s.wait(1) }), '--every', 'shot')).rejects.toThrow('--every shot writes a still of each shot, and the film has no shots there')
            await expect(async () => parseFilmArgs(['cuts.ts', '--every', 'cut'])).rejects.toThrow('--every')
        } finally {
            await rm(folder, { recursive: true, force: true })
        }
    })

    it('stop the film at a time that cannot be, and at a phrase that the voice does not say', async () => {
        const run = (list: (c: SceneClock) => Parameters<SceneClock['shots']>[0]) => compile({ one: nothing, two: (_s, c) => { c.shots(list(c)) } })
        const red = () => full('#f00')
        await expect(run(() => [[0, red], [1.5, red]])).rejects.toThrow('the shot "two 2" starts at 1.5 s, and the picture of the scene opens at 4.9 s. A number is seconds of the film, and not of the scene: give c.start + 1.5')
        await expect(run((c) => [[c.start + 1, red]])).rejects.toThrow('the first shot starts at 6.5 s, and the picture of the scene opens at 4.9 s')
        await expect(compile({ one: (_s, c) => { c.shots([[0, red], [c.end, red]]) }, two: nothing })).rejects.toThrow('the shot "one 2" starts at 5 s, and the picture of the scene starts to leave at 4.9 s. Give it an earlier time')
        await expect(run(() => [[0, red], ['loud', red]])).rejects.toThrow('narration: scene "two": the voice never says "loud"')
        await expect(run(() => [[0, red], [{} as never, red]])).rejects.toThrow('the time of shot 1 is an object with no start')
        await expect(run(() => [[0] as never])).rejects.toThrow('shot 0 is not [time, function]')
        // A text that is behind the pictures is a text that nobody sees.
        await expect(compile({ one: (s, c) => { s.add(text('hidden words')); c.shots([[0, red]]) }, two: nothing })).rejects.toThrow('narration: scene "one": shots: the text "hidden words" is in the scene before its shots, so the pictures are over it. Call c.shots first')
        await expect(compile({ one: (s, c) => { s.add(full('#111')); c.shots([[0, red]]); s.add(text('seen')) }, two: nothing })).resolves.toBeDefined()
        // With a z over 0, a text that comes before them is in front of them.
        const heading = await compile({ one: (s, c) => { s.add(text('seen', { color: '#fff' }).zIndex(2)); c.shots([[0, red]]) }, two: nothing })
        expect(colors(heading, 1)).toEqual([RED, WHITE, WHITE, WHITE, WHITE])
        await expect(compile({ one: (s, c) => { s.add(group(text('hidden words').zIndex(2))); c.shots([[0, red]]) }, two: nothing })).rejects.toThrow('the text "hidden words" is in the scene before its shots')
        await expect(compile({ one: nothing, two: (_s, c) => { c.shots([[0, red]]).shots([[0, red]]) } })).rejects.toThrow('the scene has shots already')
    })

    it('can use a cue that the script declares in the function of a shot', async () => {
        const declared: TimingFile = { ...timing, scenes: [{ ...timing.scenes[0]!, beats: [{ ...timing.scenes[0]!.beats[0]!, cues: [{ id: 'fall', phrase: 'falls', data: '#00f' }] }] }, timing.scenes[1]!] }
        const compiled = await compile({ one: (_s, c) => { c.shots([[0, () => full(c.cue('fall').data as string)]]) }, two: nothing }, { timing: declared })
        expect(colors(compiled, 1)).toEqual([BLUE])
        await expect(compile({ one: (_s, c) => { c.shots([[0, () => full('#f00')]]) }, two: nothing }, { timing: declared })).rejects.toThrow('drives nothing in the film: scene "one": fall')
        // The clock of a module counts too, also in the function of a shot.
        const own: TimingFile = { ...declared }, again: TimingFile = { ...own, scenes: own.scenes.map((scene) => ({ ...scene })) }, voice = clockOf(again)
        await expect(compile({ one: (_s, c) => { c.shots([[0, () => full(voice.scene('one').cue('fall').data as string)]]) }, two: nothing }, { timing: again })).resolves.toBeDefined()
    })

    it('are known to the checks and to the sound', async () => {
        let label: Node | undefined
        const seen: unknown[] = []
        const film = await compile({
            one: (_s, c) => {
                c.shots([[0, () => full('#111')], ['falls', () => [(seen.push(clock.font, getColorTokens()['ink'], clock.mode), full('#111')), label = text('out of the frame', { size: 60 }).at(1500, 0)], 'the fall']])
                c.on('falls', () => c.mark('lands', { at: () => label!.center }))
            },
            two: (_s, c) => { c.shots([[0, () => full('#111')]]) },
        }, { look: 'paper', font: 'mono' })
        const before = [clock.font, getColorTokens(), clock.mode, clock.canvas]
        // A place that follows a node of a shot makes the shot. The first call can wait for a font.
        try { film.soundMarks() } catch (error) { if (!isSuspend(error)) throw error; await error.promise }
        // Outside of a frame, the function of a shot has the font and the colors of its film too, and they go back after it.
        expect(seen.slice(0, 3)).toEqual(['mono', film.look.colors.ink, 'compile'])
        expect([clock.font, getColorTokens(), clock.mode, clock.canvas]).toEqual(before)
        expect(film.soundMarks()[0]).toMatchObject({ name: 'lands', x: 1.5 })
        const report = await checkFilm(film)
        expect(report.shots!.map(({ name }) => name)).toEqual(['one 1', 'the fall', 'two 1'])
        // Each shot is looked at, also in a film with no play.
        for (const { start, end } of film.shots) expect(report.sampled).toContain(Math.round((start + end) * 500) / 1000)
        expect(report.diagnostics.find(({ code }) => code === 'film.off_canvas')).toMatchObject({ shot: 'the fall' })
    })
})

describe('what each shader of a film has', () => {
    const LIGHT = 'vec3 light(Ray ray) { return vec3(1.0); }', PAINT = 'vec4 paint(vec2 at) { return vec4(1.0); }', camera = { eye: [0, -5, 1], target: [0, 0, 1] } as const
    const pictures = async (options: Parameters<typeof film>[0], make: () => Node[]) => (await compileFilm(film(options as object, (s) => { for (const node of make()) s.add(node); s.wait(1) }))).frame(0.5).ops.map((op) => (op as ImageOp).image.gpu!)

    it('comes from the film, and from the shader where the shader says', async () => {
        const [one, own, drawn] = await pictures({ shader: { grain: 0.06, vignette: 0.3, glare: 0.1, samples: 8, shutter: 1 / 60 } } as object, () => [shader({ glsl: LIGHT, camera }), shader({ glsl: LIGHT, camera, grain: 0, samples: 32, shutter: 0 }), shader({ glsl: `${PAINT} // time`, width: 50, height: 50 })])
        expect(one!.develop).toMatchObject({ grain: 0.06, vignette: 0.3, glare: 0.1 })
        expect(one!.samples).toEqual({ film: 8, draft: 2 })
        expect(own!.develop).toMatchObject({ grain: 0, vignette: 0.3 })
        expect(own!.samples.film).toBe(32)
        // A drawing on the stage has the samples and the shutter of the film, and not its lens.
        expect(drawn!.develop).toMatchObject({ grain: 0, vignette: 0, glare: 0 })
        const { times } = drawn!.data as { times: number[] }
        expect(times[7]! - times[0]!).toBeCloseTo(1 / 60 * 7 / 8, 9)
        // In a film that says nothing, all is as it was.
        expect((await pictures({}, () => [shader({ glsl: LIGHT, camera })]))[0]).toMatchObject({ develop: { grain: 0, vignette: 0, glare: 0.04 }, samples: { film: 16, draft: 4 } })
        expect((await compile({ one: (s) => { s.add(shader({ glsl: LIGHT, camera })) }, two: nothing }, { shader: { grain: 0.2 } })).frame(2).ops.map((op) => (op as ImageOp).image.gpu!.develop.grain)).toEqual([0.2])
        await expect(compileFilm(film({ shader: { tone: 'film' } as never }, nothing))).rejects.toThrow('film: shader has no tone. It has shutter, samples, glare, vignette, grain')
        await expect(compileFilm(film({ shader: { grain: 2 } }, nothing))).rejects.toThrow('film: shader: grain is 2. Give a number from 0 to 1')
    })
})
