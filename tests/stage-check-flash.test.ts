import { describe, expect, it } from 'vitest'
import { checkFilm, circle, dynamic, fadeIn, fadeOut, film, flash, numbers, rect, shader, shots, text, type FilmCheckOptions, type Node, type Stage } from '../src/stage'

const found = async (build: (s: Stage) => void, options: FilmCheckOptions = {}) => (await checkFilm(film({ fps: 30, bloom: 0 }, build), { motion: true, readingSpeed: 0, ...options })).diagnostics
    .filter(({ code }) => code === 'film.flash').map(({ time, until, message }) => ({ frames: [Math.round(time * 30), Math.round(until * 30)], message }))

/** A picture of eight words, as a dynamic drawing: the old one until a frame, and again in some frames. */
const old = (marks = 8): Node[] => Array.from({ length: marks }, (_, k) => text(`old ${'abcdefgh'[k]}`, { size: 40 }).at(-600 + k * 160, 200))
const pictures = (back: (frame: number) => boolean, marks?: number) => (s: Stage) => {
    s.add(dynamic((t) => { const frame = Math.round(t * 30); return frame < 40 ? [...old(marks)] : [circle(80, { fill: 'red' }), ...(back(frame) ? old(marks) : [])] }))
    s.wait(4)
}

describe('a thing that is on the screen for a few frames', () => {
    it('is a flash when it comes back after it left, and not when it ends at the border', async () => {
        expect(await found(pictures((frame) => frame >= 60 && frame < 62))).toEqual([{ frames: [60, 61], message: expect.stringMatching(/^The text "old a", the text "old b", the text "old c" and 5 more come back for 2 frames, 0\.67 s after they left\. A viewer sees a flash of them over the next picture\. End them when their picture ends\.$/) }])
        expect(await found(pictures(() => false))).toEqual([])
        // One frame more than a flash has is a picture, and a longer limit finds it.
        expect(await found(pictures((frame) => frame >= 60 && frame < 64))).toEqual([])
        expect(await found(pictures((frame) => frame >= 60 && frame < 64), { flashFrames: 5 })).toMatchObject([{ frames: [60, 63] }])
        expect(await found(pictures((frame) => frame >= 60 && frame < 62), { flashFrames: 2 })).toEqual([])
        expect(await found(pictures((frame) => frame >= 60 && frame < 62), { flashFrames: 0 })).toEqual([])
        for (const flashFrames of [-1, 2.5, Number.NaN]) await expect(found(pictures(() => false), { flashFrames })).rejects.toThrow('checkFilm: flashFrames is a whole number of frames, such as 4')
        // In a film of 12 frames a second, two frames are long enough to see what it is.
        const slow = (length: number) => checkFilm(film({ fps: 12, bloom: 0 }, (s) => {
            s.add(dynamic((t) => { const frame = Math.round(t * 12); return frame < 20 ? old() : [circle(80, { fill: 'red' }), ...(frame >= 26 && frame < 26 + length ? old() : [])] }))
            s.wait(5)
        }), { motion: true, readingSpeed: 0 }).then(({ diagnostics }) => diagnostics.filter(({ code }) => code === 'film.flash').length)
        expect([await slow(1), await slow(2)]).toEqual([1, 0])
        // Long after it left, it is another picture, and when it comes again in a second it flickers.
        expect(await found(pictures((frame) => frame >= 100 && frame < 102))).toEqual([])
        expect(await found(pictures((frame) => frame % 8 < 2))).toEqual([])
        // One or two marks of a drawing can come to their place again on their way.
        expect(await found(pictures((frame) => frame >= 60 && frame < 62, 3))).toEqual([])
    })

    it('is a flash when it shows before it comes', async () => {
        expect(await found((s) => {
            s.add(dynamic((t) => { const frame = Math.round(t * 30); return [...(frame < 60 ? [circle(80, { fill: 'red' })] : []), ...(frame >= 60 || frame === 50 ? old() : [])] }))
            s.wait(4)
        })).toMatchObject([{ frames: [50, 50], message: expect.stringContaining('show for 1 frame, 0.3 s before they come') }])
    })

    it('is not a mark that moves, fades, or is made new', async () => {
        // Marks that swing through the place where they were for a long time.
        expect(await found((s) => {
            s.add(dynamic((t) => Array.from({ length: 9 }, (_, k) => circle(20, { fill: 'red' }).at(-600 + k * 140, t < 1.5 ? 0 : 300 * Math.sin((t - 1.5) * 4)))))
            s.wait(4)
        })).toEqual([])
        // They are at that place in two frames, and they are there in each frame.
        expect(await found((s) => {
            s.add(dynamic((t) => { const frame = Math.round(t * 30); return Array.from({ length: 9 }, (_, k) => circle(20, { fill: 'red' }).at(-600 + k * 140, frame < 40 || frame === 60 || frame === 61 ? 0 : 60 + frame)) }))
            s.wait(4)
        })).toEqual([])
        // A fade that is three frames long, and the verbs.
        expect(await found((s) => {
            const dot = circle(60, { fill: 'red' }), star = circle(60, { fill: 'blue' }).at(300, 0)
            s.play(fadeIn(dot), { duration: 0.6 })
            s.play(fadeOut(dot), { duration: 0.1 })
            s.wait(0.3)
            s.play(fadeIn(dot), { duration: 0.05 })
            s.play(fadeOut(dot), { duration: 0.05 })
            s.add(star)
            s.play(flash(star))
            s.wait(2)
        })).toEqual([])
    })

    it('can be a node, and a picture that hides it hides the flash', async () => {
        const run = (cover: boolean) => found((s) => {
            const note = text('the note', { size: 60 })
            s.add(note)
            s.at(1, () => { s.remove(note); if (cover) s.add(rect(1920, 1080, { fill: '#123', stroke: null }).set('z', 5)); else s.add(circle(40, { fill: 'red' }).at(400, 0)) })
            s.at(1.5, () => s.add(note))
            s.at(1.5 + 2 / 30, () => s.remove(note))
            s.wait(4)
        })
        expect(await run(false)).toEqual([{ frames: [45, 46], message: 'The text "the note" comes back for 2 frames, 0.5 s after it left. A viewer sees a flash of it over the next picture. End it when its picture ends.' }])
        expect(await run(true)).toEqual([])
    })

    it('can be a picture or a shot that is there at no other time, and the bare stage between two pictures', async () => {
        const image = (fill: string, name: string) => shader({ name, uniforms: { k: (t) => t }, glsl: `vec3 paint(vec2 at) { return vec3(k) + vec3(${fill}); }` })
        expect(await found((s) => {
            const [a, b, c] = [image('0.1', 'one'), image('0.2', 'two'), image('0.3', 'three')]
            s.add(a!)
            s.at(1, () => { s.remove(a!); s.add(b!) })
            s.at(1.1, () => { s.remove(b!); s.add(c!) })
            s.at(2, () => s.remove(c!))
            s.at(2 + 1 / 30, () => s.add(circle(50, { fill: 'red' })))
            s.wait(4)
        })).toEqual([
            { frames: [30, 32], message: 'The picture "two" is on the screen for 3 frames, and at no other time. A viewer sees a flash. Give it 4 frames or more, or leave it out.' },
            { frames: [60, 60], message: 'Nothing is on the screen for 1 frame between two pictures, so the stage flashes. Let the second one start when the first one ends.' },
        ])
        // A picture that is there at another time, a small mark, and pictures that follow each other are no such thing.
        expect(await found((s) => {
            const [a, b] = [image('0.1', 'one'), image('0.2', 'two')], pages = Array.from({ length: 6 }, (_, k) => image(`0.${k}`, `page ${k}`).set('z', 2))
            s.add(a!, b!)
            s.at(1, () => s.remove(b!))
            s.at(4, () => s.add(b!.set('z', 1)))
            s.at(4.1, () => s.remove(b!))
            const dot = circle(20, { fill: 'red' }).set('z', 3)
            s.at(2, () => s.add(dot))
            s.at(2.1, () => s.remove(dot))
            pages.forEach((page, k) => { s.at(6 + k * 0.1, () => s.add(page)); s.at(6.1 + k * 0.1, () => s.remove(page)) })
            s.wait(8)
        })).toEqual([])
        const full = (fill: string) => () => rect(1920, 1080, { fill, stroke: null })
        expect(await found((s) => { shots(s, [[0, full('#f00')], [1, () => image('0.2', 'two'), 'the blink'], [1.1, full('#00f')]], { end: 4 }) })).toMatchObject([{ message: expect.stringContaining('The shot "the blink"') }])
        expect(await found((s) => { shots(s, [[0, full('#f00')], [1, full('#0f0'), 'the blink'], [1.1, full('#00f')], [3, full('#fff')]], { end: 4 }) })).toEqual([{ frames: [30, 32], message: 'The shot "the blink" is on the screen for 3 frames. A viewer sees a flash. Give it 4 frames or more, or leave it out.' }])
        // A fade through the bare stage is a cut that a viewer reads.
        expect(await found((s) => {
            const a = circle(80, { fill: 'red' }), b = circle(80, { fill: 'blue' })
            s.add(a)
            s.wait(1)
            s.play(fadeOut(a), { duration: 0.1 })
            s.wait(0.05)
            s.play(fadeIn(b), { duration: 0.1 })
            s.wait(2)
        })).toEqual([])
        expect(await found((s) => { const a = circle(80, { fill: 'red' }); s.add(a); s.wait(1); s.play(fadeOut(a), { duration: 0.2 }); s.wait(1 / 30); s.add(circle(80, { fill: 'blue' })); s.wait(2) })).toEqual([])
    })

    it('stays after a cut, or comes before it', async () => {
        const image = (fill: string) => shader({ uniforms: { k: (t) => t }, glsl: `vec3 paint(vec2 at) { return vec3(k) + vec3(${fill}); }` })
        /** A cut at frame 60, and a label over both pictures from a frame to another one. */
        const label = (from: number, to: number, how: 'dynamic' | 'node' = 'dynamic', next = '') => found((s) => {
            const [a, b] = [image('0.1'), image('0.2')], word = (text_: string) => text(text_, { size: 60 }), node = word('the label')
            s.add(a!)
            s.at(2, () => { s.remove(a!); s.add(b!.set('z', -1)) })
            if (how === 'dynamic') s.add(dynamic((t) => { const frame = Math.round(t * 30); return frame >= from && frame < to ? [word('the label')] : next && frame >= to ? [word(next)] : [] }))
            else { s.at(from / 30, () => s.add(node)); s.at(to / 30, () => s.remove(node)) }
            s.wait(4)
        })
        const late = { frames: [60, 61], message: 'The text "the label" stays for 2 frames after a cut. A viewer sees a flash of it over the next picture. End it at the cut.' }
        const soon = { frames: [58, 59], message: 'The text "the label" comes 2 frames before a cut. A viewer sees a flash of it over the picture before. Let it start at the cut.' }
        for (const how of ['dynamic', 'node'] as const) {
            expect(await label(20, 62, how), how).toEqual([late])
            expect(await label(58, 100, how), how).toEqual([soon])
            for (const [from, to] of [[20, 60], [60, 100], [20, 64], [56, 100]] as const) expect(await label(from, to, how), `${how} ${from} ${to}`).toEqual([])
        }
        // A subtitle that takes the place of another one goes on.
        for (const to of [58, 62]) expect(await label(20, to, 'dynamic', 'the next label'), `${to}`).toEqual([])
        // So does a mark that starts to move after the cut, or comes to rest before it, slow or fast.
        for (const speed of [300, 9000]) for (const place of [(t: number) => Math.max(0, t - 2.05), (t: number) => Math.min(0, t - 1.95)]) expect(await found((s) => {
            const [a, b] = [image('0.1'), image('0.2')]
            s.add(a!)
            s.at(2, () => { s.remove(a!); s.add(b!.set('z', -1)) })
            s.add(dynamic((t) => circle(30, { fill: 'red' }).at(place(t) * speed, 0)))
            s.wait(4)
        }), `speed ${speed}`).toEqual([])
        // It must be there for some time before the cut.
        expect(await label(55, 62)).toEqual([])
        // Two pictures that fade into each other are no cut, and pictures of a flip book are not either.
        for (let leaves = 54; leaves < 78; leaves++) {
            for (const over of [false, true]) expect(await found((s) => {
                const [a, b] = [image('0.1').set('z', over ? -2 : -1), image('0.2').set('z', over ? -1 : -2)], note = text('the label', { size: 60 })
                s.add(a, note)
                s.at(over ? 1.5 : 2, () => { if (over) s.play(fadeIn(b), { duration: 0.5 }); else { s.add(b); s.play(fadeOut(a), { duration: 0.5 }) } })
                s.at(leaves / 30, () => s.remove(note))
                s.at(3, () => s.wait(1))
            }), `over ${over}, leaves at ${leaves}`).toEqual([])
            expect(await found((s) => {
                const pages = Array.from({ length: 20 }, (_, k) => image(`0.${k}`).set('z', -1)), [note, next] = [text('the label', { size: 60 }), text('another one', { size: 60 }).at(0, 300)]
                pages.forEach((page, k) => { s.at(k * 5 / 30, () => s.add(page)); s.at((k * 5 + 5) / 30, () => s.remove(page)) })
                s.add(note)
                s.at(leaves / 30, () => s.remove(note))
                s.at((leaves + 1) / 30, () => s.add(next))
                s.at(4, () => {})
            }), `a flip book, ${leaves}`).toEqual([])
        }
        // A verb that brings a thing over the cut is meant.
        for (const length of [1.2, 1.5, 2]) expect(await found((s) => {
            const [a, b] = [image('0.1').set('z', -1), image('0.2').set('z', -1)], note = text('the label', { size: 60 })
            s.add(a)
            s.at(58 / 30, () => s.play(fadeIn(note), { duration: length / 30 }))
            s.at(2, () => { s.remove(a); s.add(b) })
            s.at(4, () => {})
        }), `${length}`).toEqual([])
        // The cuts of shots, also in a film where nothing else moves.
        expect(await found((s) => {
            const note = circle(40, { fill: '#fff' }), full = (fill: string) => () => rect(1920, 1080, { fill, stroke: null })
            shots(s, [[0, full('#f00')], [2, full('#0f0')]], { end: 4 })
            s.at(0.5, () => s.add(note.set('z', 3)))
            s.at(2 + 1 / 30, () => s.remove(note))
        })).toMatchObject([{ frames: [60, 60], message: expect.stringContaining('A mark stays for 1 frame after a cut') }])
    })

    it('can be rows of a table that the GLSL reads', async () => {
        /** A table of things, as a film packs them one after the other: 12 old ones, then 12 new ones that move. */
        const rows = (t: number, back: boolean, count: number): number[] => {
            const frame = Math.round(t * 30), old = frame < 40 || back && frame >= 60 && frame < 62
            const list = [...(old ? Array.from({ length: count }, (_, k) => [k + 1, 2, 3, 1]) : []), ...(old && frame >= 60 ? Array.from({ length: 6 }, (_, k) => [k + 500, t, 5, 1]) : []), ...Array.from({ length: 12 }, (_, k) => [k + 100, t, 5, 1])]
            return [...list.flat(), ...new Array<number>((32 - list.length) * 4).fill(0)]
        }
        const table = (back: boolean, as: 'texture' | 'list', count = 12) => (s: Stage) => {
            s.add(shader({
                name: 'room', ...(as === 'texture' ? { textures: { things: (t: number) => numbers(Float32Array.from(rows(t, back, count)), { size: [32, 1], channels: 4, smooth: false }) } } : { uniforms: { things: (t: number) => Array.from({ length: 32 }, (_, k) => rows(t, back, count).slice(k * 4, k * 4 + 4) as unknown as [number, number, number, number]) } }),
                // Sparks come and go, and they are meant.
                points: { sparks: { at: (t: number) => Array.from({ length: 20 }, (_, k): [number, number, number] => (Math.round(t * 30) % 50 === 0 ? [k, 1, 0] : [k, 9, -50])) } },
                camera: { eye: [0, -6, 2], target: [0, 0, 1] }, glsl: `vec3 light(Ray ray) { return ${as === 'texture' ? 'things(0)' : 'things[0]'}.rgb; }`,
            }))
            s.wait(4)
        }
        for (const as of ['texture', 'list'] as const) {
            expect(await found(table(true, as)), as).toEqual([{ frames: [60, 61], message: 'A part of the picture "room" (12 rows of its table "things") comes back for 2 frames, 0.67 s after it left. A viewer sees a flash of it over the next picture. End it when its picture ends.' }])
            expect(await found(table(false, as)), as).toEqual([])
            // Some numbers can be those of before.
            expect(await found(table(true, as, 5)), as).toEqual([])
        }
        // All rows change in place: no thing comes, and the numbers of one frame are those of before.
        expect(await found((s) => {
            s.add(shader({ textures: { wave: (t: number) => { const frame = Math.round(t * 30); return numbers(Float32Array.from({ length: 128 }, (_, k) => (frame < 40 || frame === 60 ? 1 + k : 200 + k + t)), { size: [32, 1], channels: 4 }) } }, glsl: 'vec3 paint(vec2 at) { return wave(0).rgb; }' }))
            s.wait(4)
        })).toEqual([])
    })
})
