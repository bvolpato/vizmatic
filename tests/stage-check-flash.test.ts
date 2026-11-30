import { describe, expect, it } from 'vitest'
import { checkFilm, circle, compileFilm, dynamic, fadeIn, fadeOut, film, flash, group, line, numbers, rect, rectPath, shader, shots, text, type FilmCheckOptions, type ImageOp, type Node, type Stage } from '../src/stage'
import { FlashScan } from '../src/stage/check-flash'
import { clock } from '../src/stage/track'

const check = async (build: (s: Stage) => void, options: FilmCheckOptions = {}, fps = 30) => (await checkFilm(film({ fps, bloom: 0 }, build), { motion: true, readingSpeed: 0, ...options })).diagnostics
    .filter(({ code }) => code === 'film.flash').map(({ time, until, message }) => ({ frames: [Math.round(time * fps), Math.round(until * fps)], message }))
const found = (build: (s: Stage) => void, options: FilmCheckOptions = {}, fps = 30) => check(build, { flashes: true, ...options }, fps)

/** A picture of eight words, as a dynamic drawing: the old one until a frame, and again in some frames. */
const old = (marks = 8): Node[] => Array.from({ length: marks }, (_, k) => text(`old ${'abcdefgh'[k]}`, { size: 40 }).at(-600 + k * 160, 200))
const pictures = (back: (frame: number) => boolean, marks?: number, fps = 30) => (s: Stage) => {
    s.add(dynamic((t) => { const frame = Math.round(t * fps); return frame < 40 ? [...old(marks)] : [circle(80, { fill: 'red' }), ...(back(frame) ? old(marks) : [])] }))
    s.wait(120 / fps)
}
const image = (fill: string, name = 'picture') => shader({ name, uniforms: { k: (t) => t }, glsl: `vec3 paint(vec2 at) { return vec3(k) + vec3(${fill}); }` })
const full = (fill: string) => () => rect(1920, 1080, { fill, stroke: null })
/** Two pictures of the size of the frame, with a cut at 2 s. */
const cut = (s: Stage) => {
    const [a, b] = [image('0.1').set('z', -1), image('0.2').set('z', -1)]
    s.add(a)
    s.at(2, () => { s.remove(a); s.add(b) })
    s.at(5, () => {})
}

describe('a thing that comes back for some frames', () => {
    const flashes = pictures((frame) => frame >= 60 && frame < 62)

    it('is a flash when the next picture is there, and the rule is on', async () => {
        expect(await found(flashes)).toEqual([{ frames: [60, 61], message: 'The text "old a", the text "old b", the text "old c" and 5 more come back for 2 frames (0.07 s), 0.67 s after they left. A viewer sees a flash of them over the next picture. End them when their picture ends.' }])
        expect(await check(flashes)).toEqual([])
        expect(await found(pictures(() => false))).toEqual([])
        expect(await check(flashes, { flashes: true, motion: false })).toHaveLength(1)
        await expect(check(flashes, { flashSeconds: 0.2 })).rejects.toThrow('checkFilm: flashSeconds needs flashes: true')
        for (const flashSeconds of [0, -1, Number.NaN]) await expect(found(flashes, { flashSeconds })).rejects.toThrow('checkFilm: flashSeconds is the seconds that a flash lasts at the most, such as 0.13')
    })

    it('lasts for some hundredths of a second, at each rate of frames', async () => {
        const lasts = (seconds: number, fps: number, options: FilmCheckOptions = {}) => found(pictures((frame) => frame >= 50 && frame < 50 + Math.round(seconds * fps), undefined, fps), options, fps).then((list) => list.length)
        for (const fps of [24, 30, 60, 120]) expect([await lasts(0.1, fps), await lasts(0.17, fps)], `${fps}`).toEqual([1, 0])
        expect([await lasts(1 / 12, 12), await lasts(2 / 12, 12)]).toEqual([1, 0])
        expect([await lasts(0.17, 30, { flashSeconds: 0.2 }), await lasts(0.07, 30, { flashSeconds: 0.04 })]).toEqual([1, 0])
    })

    it('is found however the next picture came', async () => {
        const note = () => text('the note', { size: 60 }), ball = () => circle(60, { fill: 'red' }).at(300, 0), back = (s: Stage, node: Node) => { s.at(2.5, () => s.add(node)); s.at(2.5 + 2 / 30, () => s.remove(node)); s.at(6, () => {}) }
        const ways: Record<string, (s: Stage) => void> = {
            // It comes while the old one leaves, before it leaves, or under it.
            crossfade: (s) => { const [a, b] = [note(), ball()]; s.add(a); s.wait(2); s.play(fadeOut(a), fadeIn(b), { duration: 0.5 }); s.wait(0.5); s.add(a.opacity(1)); s.wait(2 / 30); s.remove(a); s.wait(2) },
            before: (s) => { const [a, b] = [note(), ball()]; s.add(a); s.at(1.9, () => s.add(b)); s.at(2, () => s.remove(a)); back(s, a) },
            over: (s) => { const [a, b] = [image('0.1').set('z', 2), image('0.2')]; s.add(a); s.at(1.5, () => s.add(b)); s.at(2, () => s.remove(a)); back(s, a) },
            // The old one comes in place of it.
            'in place': (s) => { const [a, b] = [image('0.1'), image('0.2')]; s.add(a); s.at(2, () => { s.remove(a); s.add(b) }); s.at(2.5, () => { s.remove(b); s.add(a) }); s.at(2.5 + 2 / 30, () => { s.remove(a); s.add(b) }); s.at(5, () => {}) },
            'in a drawing': (s) => { s.add(dynamic((t) => { const frame = Math.round(t * 30); return frame < 60 || frame === 75 || frame === 76 ? old() : Array.from({ length: 8 }, (_, k) => rect(60, 60, { fill: '#0af' }).at(k * 120 - 500, -200)) })); s.wait(5) },
        }
        for (const [way, build] of Object.entries(ways)) expect((await found(build)).map(({ frames }) => frames), way).toEqual([way === 'crossfade' ? [90, 91] : [75, 76]])
        // What came a long time before is no next picture.
        expect(await found((s) => { const [a, b] = [note(), ball()]; s.add(a); s.at(0.5, () => s.add(b)); s.at(2, () => s.remove(a)); back(s, a) })).toEqual([])
    })

    it('is not a flash where nothing else came, long after it left, or when it comes again', async () => {
        // A lamp that goes off and blinks one time more, and a lamp that gives signs.
        for (const signs of [[[0, 2], [2.2, 2.27]], [[1.5, 1.8], [1.9, 2]], [[1.5, 1.6], [1.7, 2]]]) expect(await found((s) => {
            const lamp = circle(80, { fill: '#ff0' }).opacity(0)
            s.add(text('signal').at(0, 300), lamp)
            for (const [from, to] of signs as [number, number][]) { s.at(from, () => lamp.opacity(1)); s.at(to, () => lamp.opacity(0)) }
            s.at(5, () => {})
        }), `${signs}`).toEqual([])
        expect(await found(pictures((frame) => frame >= 100 && frame < 102))).toEqual([])
        for (const back of [(frame: number) => frame % 8 < 2, (frame: number) => [60, 61, 75, 76].includes(frame)]) expect(await found(pictures(back))).toEqual([])
        // The lights of a disk, and a small one in place of them while they are off.
        expect(await found((s) => { s.add(dynamic((t) => ([[0, 1], [1.4, 1.5]].some(([from, to]) => t >= from! && t < to!) ? Array.from({ length: 12 }, (_, k) => circle(10, { fill: '#0f0' }).at(k * 60 - 360, 0)) : [circle(3, { fill: '#555' }).at(0, 300)]))); s.wait(5) })).toEqual([])
        // A cursor blinks, and the screen is cleared soon after it came.
        expect(await found((s) => {
            const cursor = rect(20, 40, { fill: '#fff', stroke: null }), words = text('$ make test').at(0, 100)
            s.add(cursor, words)
            for (let k = 1; k < 7; k++) s.at(k / 2, () => cursor.opacity(k % 2 ? 0 : 1))
            s.at(2.7, () => s.add(text('a line').at(0, 200)))
            s.at(3.05, () => { s.remove(cursor, words); s.add(text('done')) })
            s.at(6, () => {})
        })).toEqual([])
    })

    it('is not a mark that moves, changes its color or its number, fades, or is new in each frame', async () => {
        // One or two marks of a drawing can come to their place again on their way.
        expect(await found(pictures((frame) => frame >= 60 && frame < 62, 3))).toEqual([])
        const dots = (drawn: (frame: number, k: number) => Node) => found((s) => {
            s.add(dynamic((t) => Array.from({ length: 9 }, (_, k) => drawn(Math.round(t * 30), k))))
            s.at(1.5, () => s.add(text('the next picture').at(0, 400)))
            s.wait(4)
        })
        expect(await dots((frame, k) => circle(20, { fill: 'red' }).at(-600 + k * 140, frame < 45 ? 0 : 300 * Math.sin((frame - 45) * 0.13)))).toEqual([])
        const back = (frame: number) => frame < 40 || frame === 60 || frame === 61
        expect(await dots((frame, k) => circle(20, { fill: 'red' }).at(-600 + k * 140, back(frame) ? 0 : 60 + frame))).toEqual([])
        expect(await dots((frame, k) => circle(20, { fill: back(frame) ? '#f00' : '#00f', stroke: '#fff', width: back(frame) ? 2 : 3 }).at(-600 + k * 140, 0))).toEqual([])
        expect(await dots((frame, k) => text(back(frame) ? '1 s' : '22 s', { size: 40, anchor: 'left' }).at(-600 + k * 140, 0))).toEqual([])
        expect(await found((s) => {
            const dot = circle(60, { fill: 'red' }), star = circle(60, { fill: 'blue' }).at(300, 0)
            s.play(fadeIn(dot), { duration: 0.6 })
            s.play(fadeOut(dot), { duration: 0.1 })
            s.add(text('the next picture').at(0, 400))
            s.wait(0.3)
            s.play(fadeIn(dot), { duration: 0.05 })
            s.play(fadeOut(dot), { duration: 0.05 })
            s.add(star)
            s.play(flash(star))
            s.wait(2)
        })).toEqual([])
        // A camera that cuts to a near view and back, and then moves.
        expect(await found((s) => {
            s.add(dynamic(() => Array.from({ length: 9 }, (_, k) => line([-800 + k * 180, -200], [-800 + k * 180, 200]))))
            s.at(2, () => s.camera.at(900, 0).set('sx', 4))
            s.at(3, () => s.camera.at(0, 0).set('sx', 1))
            s.at(3 + 2 / 30, () => s.camera.at(900, 0).set('sx', 4))
            s.at(6, () => {})
        })).toEqual([])
        // A cloud of thousands of particles is not followed.
        expect(await found((s) => {
            s.add(dynamic((t) => { const frame = Math.round(t * 30); return [...Array.from({ length: 1600 }, (_, k) => circle(2).at(k - 800, 400)), ...(back(frame) ? Array.from({ length: 9 }, (_, k) => circle(20).at(-600 + k * 140, 0)) : [])] }))
            s.at(1.5, () => s.add(text('the next picture')))
            s.wait(4)
        })).toEqual([])
    })

    it('can be a node, and a picture that hides it hides the flash', async () => {
        const run = (cover: boolean) => found((s) => {
            const note = text('the note', { size: 60 })
            s.add(note)
            s.at(1, () => { s.remove(note); if (cover) s.add(full('#123')().set('z', 5)); else s.add(circle(40, { fill: 'red' }).at(400, 0)) })
            s.at(1.5, () => s.add(note))
            s.at(1.5 + 2 / 30, () => s.remove(note))
            s.wait(4)
        })
        expect(await run(false)).toEqual([{ frames: [45, 46], message: 'The text "the note" comes back for 2 frames (0.07 s), 0.5 s after it left. A viewer sees a flash of it over the next picture. End it when its picture ends.' }])
        expect(await run(true)).toEqual([])
        // Pictures with an alpha, with a clip or with a blend do not hide it.
        const cutOut = image('0.0')
        cutOut.clipPath = rectPath(300, -100, 600, 200)
        for (const clear of [shader({ glsl: 'vec4 paint(vec2 at) { return vec4(0.0); }' }), cutOut, image('0.0').set('blend', 'screen')]) expect(await found((s) => {
            const note = text('the note', { size: 60 })
            s.add(note, clear.set('z', 5))
            s.at(1, () => { s.remove(note); s.add(circle(40, { fill: 'red' }).at(400, 0)) })
            s.at(1.5, () => s.add(note))
            s.at(1.5 + 2 / 30, () => s.remove(note))
            s.wait(4)
        })).toHaveLength(1)
    })

    it('is found when the last picture of the film is short, and in a film at rest', async () => {
        expect(await found((s) => {
            const note = text('the note', { size: 60 })
            s.add(note)
            s.at(1, () => { s.remove(note); s.add(circle(40, { fill: 'red' }).at(400, 0)) })
            s.at(1.5, () => s.add(note))
            s.at(1.6, () => s.remove(note))
            s.at(1.9, () => {})
        })).toHaveLength(1)
        // What is there for the last frames of the film stays.
        expect(await found((s) => {
            const note = text('the note', { size: 60 })
            s.add(note)
            s.at(1, () => { s.remove(note); s.add(circle(40, { fill: 'red' }).at(400, 0)) })
            s.at(1.5, () => s.add(note))
            s.at(1.5 + 2 / 30, () => {})
        })).toEqual([])
        expect(await found((s) => { s.add(circle(40)); s.wait(2); s.add(text('the end')); s.wait(0.07) })).toEqual([])
    })
})

describe('other flashes', () => {
    it('shows before it comes, and the old picture leaves between', async () => {
        const early = (leaves: boolean) => found((s) => {
            s.add(dynamic((t) => { const frame = Math.round(t * 30); return [...(frame < 60 || !leaves ? [circle(80, { fill: 'red' })] : []), ...(frame >= 60 || frame === 50 ? old() : [])] }))
            s.wait(4)
        })
        expect(await early(true)).toMatchObject([{ frames: [50, 50], message: expect.stringContaining('show for 1 frame (0.03 s), 0.3 s before they come') }])
        expect(await early(false)).toEqual([])
    })

    it('is a picture or a shot that is there at no other time', async () => {
        expect(await found((s) => {
            const [a, b, c] = [image('0.1', 'one'), image('0.2', 'two'), image('0.3', 'three')]
            s.add(a)
            s.at(1, () => { s.remove(a); s.add(b) })
            s.at(1.1, () => { s.remove(b); s.add(c) })
            s.at(3, () => {})
        })).toEqual([{ frames: [30, 32], message: 'The picture "two" is on the screen for 3 frames (0.1 s), and at no other time. A viewer sees a flash. Give it more than 0.13 s, or leave it out.' }])
        // A picture that is there at another time, a small mark, and pictures that follow each other are no such thing.
        expect(await found((s) => {
            const [a, b] = [image('0.1', 'one'), image('0.2', 'two')], pages = Array.from({ length: 6 }, (_, k) => image(`0.${k}`, `page ${k}`).set('z', 2))
            s.add(a, b)
            s.at(1, () => s.remove(b))
            s.at(4, () => s.add(b.set('z', 1)))
            s.at(4.1, () => s.remove(b))
            const dot = circle(20, { fill: 'red' }).set('z', 3)
            s.at(2, () => s.add(dot))
            s.at(2.1, () => s.remove(dot))
            // With holes between them, and without.
            for (const [from, step] of [[6, 0.1], [8, 0.2]] as const) pages.map((page) => (from === 6 ? page : image('0.5', 'other').set('z', 2))).forEach((page, k) => { s.at(from + k * step, () => s.add(page)); s.at(from + 0.1 + k * step, () => s.remove(page)) })
            s.wait(10)
        })).toEqual([])
        const list = (at: readonly number[]) => found((s) => { shots(s, at.map((time, k) => [time, full(['#f00', '#0f0', '#00f', '#ff0'][k % 4]!), k === 1 ? 'the blink' : `shot ${k}`] as const), { end: 5 }) })
        expect(await list([0, 1, 1.1, 3])).toEqual([{ frames: [30, 32], message: 'The shot "the blink" is on the screen for 3 frames (0.1 s). A viewer sees a flash. Give it more than 0.13 s, or leave it out.' }])
        for (const at of [[0, 1, 1.1, 1.2, 1.3, 3], [0, 2, 4.9]]) expect(await list(at)).toEqual([])
        expect(await found((s) => { shots(s, [[0, full('#f00')], [1, () => image('0.2'), 'the blink'], [1.1, full('#00f')]], { end: 4 }) })).toMatchObject([{ message: expect.stringContaining('The shot "the blink"') }])
    })

    it('is the bare stage between two pictures of the size of the frame', async () => {
        const hole = (first: () => Node, second: () => Node, fade = 0) => found((s) => {
            const [a, b] = [first(), second()]
            s.add(a)
            s.wait(2)
            if (fade > 0) s.play(fadeOut(a), { duration: fade })
            else s.remove(a)
            s.wait(1 / 30)
            s.add(b)
            s.wait(2)
        })
        expect(await hole(() => image('0.1'), full('#123'))).toEqual([{ frames: [60, 60], message: 'Nothing is on the screen for 1 frame (0.03 s) between two pictures, so the stage flashes. Let the second one start when the first one ends.' }])
        // A fade through the bare stage is a cut that a viewer reads, and words come one after the other.
        expect(await hole(full('#400'), full('#123'), 0.2)).toEqual([])
        for (const [a, b] of [[() => text('the'), () => text('quick')], [() => text('the'), full('#123')], [full('#123'), () => text('the')]] as const) expect(await hole(a, b)).toEqual([])
    })

    /** The cut of two pictures, and a label over both from a frame to another one. */
    const label = (from: number, to: number, how: 'dynamic' | 'node' = 'dynamic', next = '') => found((s) => {
        const word = (words: string) => text(words, { size: 60 }), node = word('the label')
        cut(s)
        if (how === 'dynamic') s.add(dynamic((t) => { const frame = Math.round(t * 30); return frame >= from && frame < to ? [word('the label')] : next && frame >= to ? [word(next)] : [] }))
        else { s.at(from / 30, () => s.add(node)); s.at(to / 30, () => s.remove(node)) }
    })

    it('stays after a cut', async () => {
        const late = { frames: [60, 61], message: 'The text "the label" stays for 2 frames (0.07 s) after a cut. A viewer sees a flash of it over the next picture. End it at the cut.' }
        for (const how of ['dynamic', 'node'] as const) {
            expect(await label(20, 62, how), how).toEqual([late])
            for (const [from, to] of [[20, 60], [60, 100], [20, 64], [58, 100], [55, 62]] as const) expect(await label(from, to, how), `${how} ${from} ${to}`).toEqual([])
        }
        // A subtitle that takes the place of another one goes on.
        for (const to of [58, 62]) expect(await label(20, to, 'dynamic', 'the next label'), `${to}`).toEqual([])
        // So does a mark that starts to move after the cut, slow or fast.
        for (const speed of [300, 9000]) expect(await found((s) => {
            cut(s)
            s.add(dynamic((t) => circle(30, { fill: 'red' }).at(Math.max(0, t - 2.05) * speed, 0)))
        }), `${speed}`).toEqual([])
        // A verb that takes it away over the cut is meant.
        expect(await found((s) => {
            const note = text('the label')
            cut(s)
            s.add(note)
            s.at(59 / 30, () => s.play(fadeOut(note), { duration: 2.5 / 30 }))
        })).toEqual([])
        expect(await found((s) => {
            const note = circle(40, { fill: '#fff' }).set('z', 3)
            shots(s, [[0, full('#f00')], [2, full('#0f0')]], { end: 4 })
            s.at(0.5, () => s.add(note))
            s.at(2 + 1 / 30, () => s.remove(note))
        })).toMatchObject([{ frames: [60, 60], message: expect.stringContaining('A mark stays for 1 frame (0.03 s) after a cut') }])
    })

    it('is not one of a line, of a row or of a group that stays over the cut, and not a blink', async () => {
        const words = ['never', 'wait', 'for', 'the', 'one']
        for (const how of ['text', 'dot', 'group'] as const) expect(await found((s) => {
            const things = words.map((word, k) => (how === 'text' ? text(word) : circle(how === 'dot' ? 8 : 8 + 9 * k, { fill: '#fff' })).at(-600 + k * 220, how === 'group' ? k * 90 : 0))
            cut(s)
            s.add(how === 'group' ? group(group(...things)) : things)
            things.forEach((thing, k) => s.at(2 + (2 + k * 12) / 30, () => thing.hide()))
        }), how).toEqual([])
        // A cursor blinks over the cut.
        expect(await found((s) => { cut(s); s.add(dynamic((t) => (Math.floor((t + 0.43) * 2) % 2 === 0 ? [rect(20, 40, { fill: '#fff', stroke: null })] : []))) })).toEqual([])
        // Shots of an inset are no cuts of the whole frame.
        expect(await found((s) => {
            const inset = (fill: string) => () => rect(400, 300, { fill, stroke: null }).at(600, 0), note = text('at the left').at(-600, 0)
            shots(s, [[0, inset('#f00')], [2, inset('#0f0')]], { end: 5 })
            s.add(note)
            s.at(2 + 2 / 30, () => s.remove(note))
        })).toEqual([])
    })

    it('is not at two pictures that fade into each other, and not in a flip book', async () => {
        for (let leaves = 54; leaves < 78; leaves++) {
            for (const over of [false, true]) expect(await found((s) => {
                const [a, b] = [image('0.1').set('z', over ? -2 : -1), image('0.2').set('z', over ? -1 : -2)], note = text('the label', { size: 60 })
                s.add(a, note)
                s.at(over ? 1.5 : 2, () => { if (over) s.play(fadeIn(b), { duration: 0.5 }); else { s.add(b); s.play(fadeOut(a), { duration: 0.5 }) } })
                s.at(leaves / 30, () => s.remove(note))
                s.at(3, () => s.wait(1))
            }), `over ${over}, leaves at ${leaves}`).toEqual([])
            expect(await found((s) => {
                const pages = Array.from({ length: 20 }, (_, k) => image(`0.${k}`).set('z', -1)), note = text('the label', { size: 60 })
                pages.forEach((page, k) => { s.at(k * 5 / 30, () => s.add(page)); s.at((k * 5 + 5) / 30, () => s.remove(page)) })
                s.add(note)
                s.at(leaves / 30, () => s.remove(note))
                s.at(4, () => {})
            }), `a flip book, ${leaves}`).toEqual([])
        }
    })
})

describe('rows of a table that the GLSL reads', () => {
    /** A table of things, as a film packs them one after the other: old ones, and from a frame on new ones. */
    const rows = (t: number, back: boolean, count: number): number[] => {
        const frame = Math.round(t * 30), there = frame < 40 || back && frame >= 63 && frame < 65
        const list = [...(there ? Array.from({ length: frame < 40 ? 12 : count }, (_, k) => [k + 1, 2, 3, 1]) : []), ...(there && frame >= 63 ? Array.from({ length: 6 }, (_, k) => [k + 500, t, 5, 1]) : []), ...(frame < 40 ? [] : Array.from({ length: 12 }, (_, k) => [k + 100, 7, 5, 1]))]
        return [...list.flat(), ...new Array<number>((32 - list.length) * 4).fill(0)]
    }
    let calls = 0
    const table = (back: boolean, as: 'texture' | 'list', count = 12, seconds = 4) => (s: Stage) => {
        s.add(shader({
            name: 'room', ...(as === 'texture' ? { textures: { things: (t: number) => { calls++; return numbers(Float32Array.from(rows(t, back, count)), { size: [32, 1], channels: 4, smooth: false }) } } } : { uniforms: { things: (t: number) => { calls++; return Array.from({ length: 32 }, (_, k) => rows(t, back, count).slice(k * 4, k * 4 + 4) as unknown as [number, number, number, number]) } } }),
            // Sparks come and go, and they are meant.
            points: { sparks: { at: (t: number) => Array.from({ length: 20 }, (_, k): [number, number, number] => (Math.round(t * 30) % 50 === 0 ? [k, 1, 0] : [k, 9, -50])) } },
            camera: { eye: [0, -6, 2], target: [0, 0, 1] }, glsl: `vec3 light(Ray ray) { return ${as === 'texture' ? 'things(0)' : 'things[0]'}.rgb; }`,
        }))
        s.wait(seconds)
    }

    it('come back for some frames, and some numbers that are those of before do not', async () => {
        for (const as of ['texture', 'list'] as const) {
            expect(await found(table(true, as)), as).toEqual([{ frames: [63, 64], message: 'A part of the picture "room" (12 rows of its table "things") comes back for 2 frames (0.07 s), 0.77 s after it left. A viewer sees a flash of it over the next picture. End it when its picture ends.' }])
            expect(await found(table(false, as)), as).toEqual([])
            expect(await found(table(true, as, 5)), as).toEqual([])
        }
        const wave = (make: (frame: number, k: number) => number, size: [number, number] = [32, 1]) => found((s) => {
            s.add(shader({ textures: { wave: (t: number) => numbers(Float32Array.from({ length: size[0] * size[1] * 4 }, (_, k) => make(Math.round(t * 30), k)), { size, channels: 4 }) }, glsl: 'vec3 paint(vec2 at) { return wave(0).rgb; }' }))
            s.wait(4)
        })
        const back = (frame: number) => frame < 40 || frame === 60
        // All rows change in place: no thing comes, and the numbers of one frame are those of before.
        expect(await wave((frame, k) => (back(frame) ? 1 + k : 200 + k + frame))).toEqual([])
        // The windows of a house flicker one time, and nothing else comes.
        expect(await wave((frame, k) => (back(frame) ? 1 + k : 0))).toEqual([])
        // A table with many numbers is a picture or a simulation.
        expect(await wave((frame, k) => (k < 4 * 64 ? (back(frame) ? 1 + k : 0) : k < 8 * 64 ? (frame < 40 ? 0 : 900 + k) : 0), [64, 128])).toEqual([])
    })

    it('are read when a picture is made, and in each frame only after rows left', async () => {
        const count = async (build: (s: Stage) => void, options: FilmCheckOptions) => { calls = 0; await check(build, options); return calls }
        for (const as of ['texture', 'list'] as const) {
            const steady = (s: Stage) => { s.add(shader({ ...(as === 'texture' ? { textures: { things: () => { calls++; return numbers(Float32Array.from({ length: 128 }, (_, k) => k), { size: [32, 1], channels: 4 }) } } } : { uniforms: { things: () => { calls++; return Array.from({ length: 32 }, (_, k): [number, number, number, number] => [k, 1, 1, 1]) } } }), glsl: `vec3 paint(vec2 at) { return ${as === 'texture' ? 'things(0)' : 'things[0]'}.rgb; }` })); s.wait(4) }
            expect(await count(steady, { flashes: true }), as).toBe(await count(steady, {}))
            const off = await count(table(true, as, 12, 10), {}), on = await count(table(true, as, 12, 10), { flashes: true })
            expect(on, as).toBeGreaterThan(off)
            // It has 300 frames, and rows left two times, at 1.3 s and at 2.2 s.
            expect(on - off, as).toBeLessThan(150)
        }
    })

    it('are not those of solids, whose data is made when somebody reads it', () => {
        const gpu = { painter: 'solids', get data(): never { throw new Error('the data of the solids') } }
        const picture = { kind: 'image', image: { src: '', width: 1920, height: 1080, gpu }, matrix: [1, 0, 0, 1, 0, 0], alpha: 1, node: circle(9) } as unknown as ImageOp
        const scan = new FlashScan(1920, 1080, 30, 0.13)
        for (let index = 0; index < 20; index++) scan.look([picture], index, true)
        expect(scan.flashes(20)).toEqual([])
    })

    it('are on the marks of a shader that a check asks for, and the clock forgets them', async () => {
        const node = image('0.1'), asked = shader({ uniforms: { list: (t: number) => [[t, 1, 2], [t, 3, 4]] }, glsl: 'vec3 paint(vec2 at) { return list[0]; }' }).at(0, 2)
        const compiled = await compileFilm(film({ fps: 30 }, (s) => { s.add(node, asked); s.wait(3) }))
        const tables = (time: number, late: number, of: ReadonlySet<Node> | null) => compiled.frame(time, null, late, of).ops.map((op) => (op.kind === 'image' ? op.tables?.map(({ name, channels }) => `${name} ${channels}`) : undefined))
        expect(tables(1, 0, new Set([asked]))).toEqual([undefined, ['list 3']])
        expect(clock.tables).toBeNull()
        expect(tables(1.1, 0.2, new Set([asked]))).toEqual([undefined, ['list 3']])
        expect(tables(1.15, 0.2, null)).toEqual([undefined, undefined])
        let bad = false
        const broken = await compileFilm(film({ fps: 30 }, (s) => { s.add(dynamic(() => { if (bad) throw new Error('broken'); return [] })); s.wait(3) }))
        bad = true
        expect(() => broken.frame(2, null, 0, new Set([asked]))).toThrow('broken')
        expect(clock.tables).toBeNull()
    })
})
