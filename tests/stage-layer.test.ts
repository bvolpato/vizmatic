import { Resvg } from '@resvg/resvg-js'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { describe, expect, it } from 'vitest'
import {
    checkFilm, circle, compileFilm, dynamic, fade, fadeIn, film, flatOps, frameToSvg, group, image, layer, narrated, radialGradient, rect, row, text, to,
    type CompiledFilm, type DrawOp, type LayerOp, type Stage,
} from '../src/stage'
import { decodeGpuJob, encodeGpuJob } from '../src/stage/gpu-wire'

const W = 200, H = 100

async function make(add: (s: Stage) => void, options: object = {}): Promise<CompiledFilm> {
    return compileFilm(film({ width: W, height: H, fps: 10, background: '#000000', bloom: 0, ...options }, (s) => { add(s); s.wait(1) }))
}

function draw(compiled: CompiledFilm, time = 0.5) {
    const { pixels } = new Resvg(frameToSvg(compiled.frame(time))).render()
    return (x: number, y: number) => [...pixels.subarray((y * W + x) * 4, (y * W + x) * 4 + 3)]
}

const layersOf = (compiled: CompiledFilm, time = 0.5) => compiled.frame(time).ops.filter((op: DrawOp): op is LayerOp => op.kind === 'layer')
const red = () => rect(80, 60, { fill: '#ff0000', stroke: null })
const blue = () => rect(40, 30, { fill: '#0000ff', stroke: null })
const near = (found: number[], wanted: number[], by = 2) => found.forEach((value, i) => expect(Math.abs(value - wanted[i]!), `${found} is not ${wanted}`).toBeLessThanOrEqual(by))

describe('layer', () => {
    it('fades as one picture, where a group shows the mark behind', async () => {
        near(draw(await make((s) => { s.add(group(red(), blue()).opacity(0.5)) }))(100, 50), [64, 0, 128])
        near(draw(await make((s) => { s.add(layer(red(), blue()).opacity(0.5)) }))(100, 50), [0, 0, 128])
    })

    it('is nothing when it changes nothing, and a picture as soon as a mark in it blends', async () => {
        const plain = await make((s) => { s.add(layer(red(), blue())) })
        expect(layersOf(plain)).toHaveLength(0)
        expect(frameToSvg(plain.frame(0.5))).toBe(frameToSvg((await make((s) => { s.add(group(red(), blue())) })).frame(0.5)))
        // A mark that blends has only its layer behind it, also at full opacity, so a fade starts with no jump.
        const inside = await make((s) => { s.add(rect(W, H, { fill: '#808080', stroke: null }), layer(blue().set('blend', 'screen'))) })
        near(draw(inside)(100, 50), [0, 0, 255])
        const whole = await make((s) => { s.add(rect(W, H, { fill: '#808080', stroke: null }), layer(blue()).set('blend', 'screen')) })
        near(draw(whole)(100, 50), [128, 128, 255])
        // The marks of a layer do not take its blend: blue covers red, and the picture multiplies.
        const marks = await make((s) => { s.add(rect(W, H, { fill: '#808080', stroke: null }), layer(red(), blue()).set('blend', 'multiply')) })
        near(draw(marks)(100, 50), [0, 0, 128])
        expect(layersOf(await make((s) => { s.add(layer(blue().glow(8))) }))).toHaveLength(1)
    })

    it('multiplies nested opacities one time, and keeps the z order of its children', async () => {
        near(draw(await make((s) => { s.add(layer(layer(blue().zIndex(2), red()).opacity(0.5)).opacity(0.5)) }))(100, 50), [0, 0, 64])
    })

    it('blurs the finished picture, scales the blur with the node and the camera, and brings in what is outside the frame', async () => {
        const soft = draw(await make((s) => { s.add(red().blur(8)) }))
        expect(soft(100, 50)[0]).toBeGreaterThan(245)
        // The edge of the picture is at half its light, and its light goes on past the edge.
        near(soft(60, 50), [128, 0, 0], 12)
        expect(soft(48, 50)[0]).toBeGreaterThan(8)
        expect(layersOf(await make((s) => { s.add(red().scale(2).blur(2)); s.camera.set('sx', 1.5); s.camera.set('sy', 1.5) }))[0]!.blur).toBeCloseTo(6, 6)
        const outside = draw(await make((s) => { s.add(rect(40, 60, { fill: '#ff0000', stroke: null }).at(-122, 0).blur(10)) }))
        expect(outside(1, 50)[0]).toBeGreaterThan(60)
        expect(layersOf(await make((s) => { s.add(red().blur(0.01)) }))).toHaveLength(0)
    })

    it('animates its blur', async () => {
        const compiled = await make((s) => { const node = red(); s.add(node); s.play(to(node, (n) => n.blur(10)), { duration: 1 }) })
        expect(layersOf(compiled, 0)).toHaveLength(0)
        expect(layersOf(compiled, 0.5)[0]!.blur).toBeCloseTo(5, 1)
        expect(layersOf(compiled, 1.2)[0]!.blur).toBeCloseTo(10, 6)
    })

    it('shows a node only where the matte is, or is not, whatever the color of the matte', async () => {
        const cut = draw(await make((s) => { s.add(red().matte(circle(15, { fill: '#000000', stroke: null }))) }))
        near(cut(100, 50), [255, 0, 0])
        near(cut(130, 50), [0, 0, 0])
        const rest = draw(await make((s) => { s.add(red().matte(circle(15, { fill: '#00ff00', stroke: null }), { invert: true })) }))
        near(rest(100, 50), [0, 0, 0])
        near(rest(130, 50), [255, 0, 0])
        const half = draw(await make((s) => { s.add(red().matte(rect(200, 200, { fill: '#000000', stroke: null }).opacity(0.5))) }))
        near(half(100, 50), [128, 0, 0])
        const edge = draw(await make((s) => { s.add(red().matte(circle(40, { fill: radialGradient([0, 0], 40, ['#ffffff', '#ffffff00']), stroke: null }))) }))
        near(edge(120, 50), [128, 0, 0], 12)
        // A matte that has no mark shows nothing, and an inverted one shows all.
        near(draw(await make((s) => { s.add(red().matte(circle(15, { fill: '#fff', stroke: null }).opacity(0))) }))(100, 50), [0, 0, 0])
        near(draw(await make((s) => { s.add(red().matte(circle(15, { fill: '#fff', stroke: null }).opacity(0), { invert: true })) }))(100, 50), [255, 0, 0])
    })

    it('keeps a matte in the coordinates of its node, moves it on the timeline, and leaves it out of bounds and reveals', async () => {
        const matte = circle(10, { fill: '#fff', stroke: null }), node = red().matte(matte)
        expect(red().matte(rect(900, 900)).bounds()).toMatchObject({ width: 80, height: 60 })
        const compiled = await make((s) => { s.add(node.at(20, 0)); s.play(to(matte, (m) => m.at(30, 0)), { duration: 1 }) })
        near(draw(compiled, 0)(120, 50), [255, 0, 0])
        near(draw(compiled, 1.5)(150, 50), [255, 0, 0])
        near(draw(compiled, 1.5)(120, 50), [0, 0, 0])
        expect(node.bounds()).toMatchObject({ width: 80, height: 60 })
        expect(node.leaves()).not.toContain(matte)
        const copy = node.clone()
        expect(copy.matteNode).not.toBe(matte)
        expect(copy.matteNode!.parent).toBe(copy)
        copy.matte(null)
        expect(copy.matteNode).toBeNull()
        // A copy that is drawn has the matte too.
        near(draw(await make((s) => { s.add(red().matte(circle(15, { fill: '#fff', stroke: null })).clone()) }))(130, 50), [0, 0, 0])
    })

    it('is not a part of what a layout measures, what a staggered fade counts, and what a highlight reads', async () => {
        const picture = layer(red()).matte(rect(900, 900, { fill: '#fff', stroke: null }))
        expect(picture.children).toHaveLength(1)
        const pair = row([picture, rect(20, 20)], { gap: 10 })
        expect(pair.nodes[1]!.bounds().x - (picture.bounds().x + picture.bounds().width)).toBeCloseTo(10, 3)
        const staged = layer(red(), blue()).matte(rect(900, 900, { fill: '#fff', stroke: null }))
        const compiled = await make((s) => { s.play(fadeIn(staged, { lag: 1, duration: 1 })) })
        near(draw(compiled, 1.2)(100, 50), [0, 0, 255])
        expect(draw(compiled, 0.45)(70, 50)[0]).toBeGreaterThan(200)
    })

    it('holds for the whole film, so it is set before the node is on the stage', async () => {
        const spot = () => circle(10, { fill: '#fff', stroke: null })
        await expect(make((s) => { const node = red(); s.add(node); node.matte(spot()) })).rejects.toThrow('Set it before s.add or the first play')
        await expect(make((s) => { const node = red().matte(spot()); s.add(node); s.wait(1); node.matte(null) })).rejects.toThrow('a matte holds for the whole film')
        await expect(make((s) => { const node = red(); s.add(node); s.play(to(node, (n) => n.matte(spot()))) })).rejects.toThrow('a matte holds for the whole film')
        // A matte that brings its own motion is on the timeline with its node.
        const word = circle(10, { fill: '#fff', stroke: null }).opacity(0)
        const compiled = await make((s) => { s.add(red().matte(word)); s.play(fade(word, 1), { duration: 1 }) })
        near(draw(compiled, 0)(100, 50), [0, 0, 0])
        near(draw(compiled, 1.5)(100, 50), [255, 0, 0])
        const moved = await make((s) => { const edge = spot(); s.add(red().matte(edge)); s.wait(1); edge.at(25, 0) })
        near(draw(moved, 0.5)(100, 50), [255, 0, 0])
        near(draw(moved, 1.5)(100, 50), [0, 0, 0])
    })

    it('does not jump when a blur comes to zero at a part of the opacity', async () => {
        const compiled = await make((s) => { const node = group(red(), blue()).opacity(0.5).blur(6); s.add(node); s.play(to(node, (n) => n.blur(0)), { duration: 1 }) })
        near(draw(compiled, 1)(100, 50), [0, 0, 128])
        near(draw(compiled, 1.5)(100, 50), [0, 0, 128])
    })

    it('limits a blur to what both painters can draw, and makes a small blur small work', async () => {
        const large = await make((s) => { s.add(red().blur(40)); s.camera.set('sx', 4); s.camera.set('sy', 4) })
        expect(layersOf(large)[0]!.blur).toBeCloseTo(100 * 0.4 / 3, 6)
        const [, width] = /<filter[^>]* width="([\d.]+)"/.exec(frameToSvg((await make((s) => { s.add(rect(10, 10, { fill: '#fff', stroke: null }).blur(2)) })).frame(0)))!
        expect(Number(width)).toBeLessThan(40)
        const [, mask] = /<mask[^>]* width="([\d.]+)"/.exec(frameToSvg((await make((s) => { s.add(rect(10, 10, { fill: '#fff', stroke: null }).matte(circle(3, { fill: '#fff', stroke: null }), { invert: true })) })).frame(0)))!
        expect(Number(mask)).toBeLessThan(40)
    })

    it('draws pictures in a layer and in a matte', async () => {
        const dot = new Resvg('<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><rect width="2" height="2" fill="#00ff00"/></svg>').render().asPng()
        const src = `data:image/png;base64,${Buffer.from(dot).toString('base64')}`
        const compiled = await make((s) => {
            s.add(layer(image(src, { width: 40, height: 40 })).opacity(0.5).at(-40, 0))
            s.add(red().matte(image(src, { width: 20, height: 20 })).at(40, 0))
        })
        // The painters get prepared pictures, also inside a layer.
        const pictures = layersOf(compiled).flatMap((op) => [...op.ops, ...(op.matte?.ops ?? [])]).filter((op) => op.kind === 'image')
        expect(pictures.map((op) => op.kind === 'image' && Boolean(op.image.asset))).toEqual([true, true])
        near(draw(compiled)(60, 50), [0, 128, 0])
        near(draw(compiled)(140, 50), [255, 0, 0])
        near(draw(compiled)(160, 50), [0, 0, 0])
    })

    it('says what to give', () => {
        expect(() => red().blur(-1)).toThrow('blur: the radius is -1. Give zero or more stage units, such as 12')
        expect(() => red().blur(Number.NaN)).toThrow('blur: the radius is NaN')
        expect(() => red().matte('WORD' as never)).toThrow('matte: the shape is "WORD". Give a node')
        const holder = group(red()), inside = holder.children[0]!
        expect(() => inside.matte(holder)).toThrow('Give a shape of its own')
    })

    it('draws frames with pictures that start far outside the frame, at any zoom', async () => {
        // resvg stops with an error on a group that is a frame away from the corner of the picture that it is in.
        for (const [zoom, blur] of [[1, 6], [12, 6], [1, 0]] as const) {
            const far = await make((s) => {
                s.add(layer(
                    rect(4000, 3000, { fill: '#101010', stroke: null }).at(-1900, -1400),
                    layer(red().set('blend', 'screen'), blue().at(90, 40).glow(20)).opacity(0.7).blur(3),
                    circle(30, { fill: '#00ff00', stroke: null }).at(170, 90).set('blend', 'overlay'),
                ).opacity(0.8).blur(blur).matte(rect(6000, 6000, { fill: '#fff', stroke: null })))
                s.camera.set('sx', zoom)
                s.camera.set('sy', zoom)
            })
            expect(draw(far)(100, 50)[0]).toBeGreaterThan(50)
        }
    })

    it('gives tools the marks of a layer with its opacity, and clips them to its matte', async () => {
        const compiled = await make((s) => { s.add(layer(red(), blue()).opacity(0.5).matte(circle(10, { fill: '#fff', stroke: null }))) })
        const flat = flatOps(compiled.frame(0.5).ops)
        expect(flat).toHaveLength(2)
        expect(flat.every((op) => op.kind === 'path' && op.fillAlpha === 0.5 && op.clips?.length === 1)).toBe(true)
    })

    it('lets the check see what an inverted matte hides', async () => {
        const wipe = (to: number) => make((s) => {
            s.add(layer(text('before', { size: 40 })).matte(rect(W, H, { fill: '#fff', stroke: null }).at(to, 0), { invert: true }))
            s.add(layer(text('after', { size: 40 })).matte(rect(W, H, { fill: '#fff', stroke: null }).at(to, 0)))
        }, { width: W, height: H })
        const codes = async (compiled: CompiledFilm) => (await checkFilm(compiled, { times: [0.5] })).diagnostics.map((found) => found.code)
        expect(await codes(await wipe(0))).not.toContain('film.text_overlap')
        expect(flatOps((await wipe(0)).frame(0.5).ops)).toHaveLength(5)
        expect(flatOps((await wipe(-W)).frame(0.5).ops).length).toBeGreaterThanOrEqual(6)
    })

    it('lets the check read a text in a layer', async () => {
        const off = await make((s) => { s.add(layer(text('runs off the canvas', { size: 60 })).at(80, 0).opacity(0.9)) })
        expect((await checkFilm(off, { times: [0.5] })).diagnostics.map((found) => found.code)).toContain('film.off_canvas')
    })

    it('crosses to the GPU page whole', async () => {
        const frame = (await make((s) => { s.add(layer(red(), layer(blue()).blur(4)).opacity(0.5).matte(circle(10, { fill: '#fff', stroke: null }), { invert: true })) })).frame(0.5)
        const bytes = encodeGpuJob({ frames: [frame], width: W, height: H, dither: false })
        const back = decodeGpuJob(bytes.buffer as ArrayBuffer)
        const strip = (value: unknown) => JSON.parse(JSON.stringify(value, (key, entry) => (key === 'node' ? undefined : entry)))
        expect(strip('frames' in back && back.frames[0])).toEqual(strip(frame))
    })
})

describe('sceneFade', () => {
    const word = (said: string, start: number) => ({ text: said, start, end: start + 0.3 })
    const timing = { lead: 0.5, gap: 0.4, tail: 1, scenes: ['a', 'b'].map((id) => ({ id, beats: [{ say: 'One two.', duration: 1, hold: 0.5, words: [word('One', 0), word('two.', 0.5)] }] })) }
    const make = (sceneFade?: 'marks' | 'picture') => compileFilm(narrated({
        width: W, height: H, fps: 20, background: '#000000', bloom: 0, intro: false, timing, ...(sceneFade ? { sceneFade } : {}),
        scenes: {
            a: (s, c) => { const kept = circle(8, { fill: '#00ff00', stroke: null }).at(-90, 0); s.add(red(), blue(), kept); c.keep(kept) },
            b: (s, c) => { s.add(red()); s.add(blue()); const taken = circle(8, { fill: '#00ff00', stroke: null }).at(-90, 0); s.add(taken); c.take(taken) },
        },
    }))

    it('fades a scene as one picture, and leaves what goes on to the next scene', async () => {
        const compiled = await make('picture')
        const leaves = 0.5 + 1.5 - 0.24 + 0.13
        const [picture] = layersOf(compiled, leaves)
        expect(picture!.alpha).toBeGreaterThan(0.2)
        expect(picture!.alpha).toBeLessThan(0.8)
        expect(picture!.ops).toHaveLength(2)
        // In the middle of the fade, the color behind is not in the mark in front.
        expect(draw(compiled, leaves)(100, 50)[0]).toBeLessThan(3)
        expect(draw(compiled, leaves)(100, 50)[2]).toBeGreaterThan(50)
        near(draw(compiled, leaves)(10, 50), [0, 255, 0])
        // At rest a scene is drawn as it is, and after it left it is not drawn.
        expect(layersOf(compiled, 1.2)).toHaveLength(0)
        expect(compiled.frame(2.15).ops.filter((op) => op.kind !== 'layer' && op.kind === 'path' && op.fill && JSON.stringify(op.fill).startsWith('[255,'))).toHaveLength(0)
// The next scene arrives as one picture too.
        const arrives = Array.from({ length: 60 }, (_, i) => 2.1 + i / 40).filter((time) => layersOf(compiled, time).length > 0)
        expect(arrives.length).toBeGreaterThan(3)
        expect(layersOf(compiled, arrives[2]!)[0]!.ops).toHaveLength(2)
    })

    it('keeps a mark that blends as it is at rest when a fade starts and ends, and lets a later scene bring a node back', async () => {
        let back!: ReturnType<typeof circle>
        const compiled = await compileFilm(narrated({
            width: W, height: H, fps: 20, background: '#806040', bloom: 0, intro: false, timing, sceneFade: 'picture',
            scenes: {
                a: (s) => { back = circle(10, { fill: '#00ff00', stroke: null }).at(-80, 0); s.add(red().set('blend', 'multiply'), back) },
                b: (s) => { s.add(blue()); s.play(fadeIn(back, { duration: 0.2 })) },
            },
        }))
        const leaves = 0.5 + 1.5 - 0.24
        // The marks under a scene that fades are not counted two times by a tool.
        expect(flatOps(compiled.frame(leaves + 0.05).ops)).toHaveLength(2)
        near(draw(compiled, leaves - 0.001)(100, 50), [128, 0, 0])
        near(draw(compiled, leaves + 0.005)(100, 50), [128, 0, 0], 4)
        near(draw(compiled, 3.4)(20, 50), [0, 255, 0])
    })

    it('keeps the blend of a mark over a node that goes on from the scene before', async () => {
        const build = (sceneFade: 'marks' | 'picture') => compileFilm(narrated({
            width: W, height: H, fps: 20, background: '#e0c080', bloom: 0, intro: false, timing, sceneFade,
            scenes: {
                a: (s, c) => { const kept = circle(8, { fill: '#00ff00', stroke: null }).at(-90, 0); s.add(kept); c.keep(kept) },
                b: (s, c) => { const taken = circle(8, { fill: '#00ff00', stroke: null }).at(-90, 0); s.add(taken); c.take(taken); s.add(rect(80, 60, { fill: '#0c0c0c', stroke: null }).set('blend', 'multiply')) },
            },
        }))
        const picture = await build('picture'), marks = await build('marks')
        expect(draw(picture, 3.2)(100, 50)).toEqual(draw(marks, 3.2)(100, 50))
        expect(layersOf(picture, 3.2)).toHaveLength(0)
        for (const compiled of [picture]) near(draw(compiled, 4.85)(100, 50), draw(compiled, 4.95)(100, 50), 30)
    })

    it('lets a verb change a drawing that has a matte', async () => {
        const compiled = await compileFilm(film({ width: W, height: H, fps: 10, background: '#000000', bloom: 0 }, (s) => { const art = dynamic(() => red().matte(circle(15, { fill: '#fff', stroke: null }))); s.add(art); s.play(to(art, (n) => n.scale(1.3))); s.wait(1) }))
        near(draw(compiled, 1.2)(100, 50), [255, 0, 0])
    })

    it('cuts from one scene to the next with no fade, keeps what goes on, and lets a later scene bring a node back', async () => {
        let back!: ReturnType<typeof circle>
        const compiled = await compileFilm(narrated({
            width: W, height: H, fps: 20, background: '#e0c080', bloom: 0, intro: false, timing, sceneFade: 'cut', firstSceneTransition: 'cut',
            scenes: {
                a: (s, c) => { const kept = circle(8, { fill: '#00ff00', stroke: null }).at(-90, 0); back = circle(8, { fill: '#ff00ff', stroke: null }).at(-60, 0); s.add(red(), back, kept); c.keep(kept) },
                b: (s, c) => { s.add(blue()); const taken = circle(8, { fill: '#00ff00', stroke: null }).at(-90, 0); s.add(taken); c.take(taken); s.at(3, () => s.play(fadeIn(back, { duration: 0.2 }))) },
            },
        }))
        // Scene a ends at 2, and the next one opens a moment before that.
        const cut = 0.5 + 1.5 - 0.05, at = (time: number) => draw(compiled, time)
        near(at(0)(100, 50), [255, 0, 0])
        near(at(cut - 0.002)(100, 50), [255, 0, 0])
        near(at(cut + 0.002)(100, 50), [0, 0, 255])
        // No frame shows the background where a scene is, or both scenes, and no layer fades.
        for (let time = cut - 0.4; time < cut + 0.4; time += 0.01) {
            expect(layersOf(compiled, time)).toHaveLength(0)
            near(at(time)(10, 50), [0, 255, 0])
        }
        near(at(2.5)(40, 50), [224, 192, 128])
        near(at(3.4)(40, 50), [255, 0, 255])
        // The last picture fades, and it is cut with lastSceneTransition.
        expect(at(compiled.duration - 0.2)(100, 50)[0]).toBeGreaterThan(20)
    })

    it('puts a cut on a frame for both scenes, hands a kept picture over there, and stops a node that comes after it', async () => {
        const wall = (fill: string) => rect(W, H, { fill, stroke: null }), mark = () => circle(8, { fill: '#00ff00', stroke: null }).at(-90, 0)
        // Lengths that put the end of scene a on, beside and between the frames.
        for (const duration of [1, 1.0167, 1.02, 1.0333, 1.051, 1.0667]) {
            const own = { ...timing, gap: 0.2, scenes: timing.scenes.map((scene) => ({ ...scene, beats: scene.beats.map((beat) => ({ ...beat, duration })) })) }
            const compiled = await compileFilm(narrated({
                width: W, height: H, fps: 30, background: '#e0c080', bloom: 0, intro: false, timing: own, sceneFade: 'cut', firstSceneTransition: 'cut',
                scenes: { a: (s, c) => { const kept = mark(); s.add(wall('#ff0000'), kept); c.keep(kept) }, b: (s, c) => { s.add(wall('#0000ff')); const taken = mark(); c.take(taken) } },
            }))
            const end = 0.5 + duration + 0.5
            for (let frame = Math.floor((end - 0.2) * 30); frame < (end + 0.4) * 30; frame++) {
                const color = draw(compiled, frame / 30)(150, 50)
                expect([color[0]! > 250 && color[2]! < 5, color[0]! < 5 && color[2]! > 250].filter(Boolean)).toHaveLength(1)
                near(draw(compiled, frame / 30)(10, 50), [0, 255, 0])
            }
        }
        await expect(async () => compileFilm(narrated({
            width: W, height: H, fps: 30, background: '#e0c080', bloom: 0, intro: false, timing, sceneFade: 'cut',
            scenes: { a: (s) => { const late = red(); s.add(late); s.at(1.98, () => late.show()) }, b: (s) => { s.add(blue()) } },
        }))).rejects.toThrow('It would stay over the next scene')
    })

    it('fades the title card as one picture', async () => {
        const compiled = await compileFilm(narrated({
            width: W, height: H, fps: 20, background: '#000000', bloom: 0, timing: { ...timing, intro: 1, lead: 1.5 }, sceneFade: 'picture',
            intro: (s) => { s.add(red(), blue()) },
            scenes: { a: (s) => { s.add(red()) }, b: (s) => { s.add(red()) } },
        }))
        expect(layersOf(compiled, 0.25)).toHaveLength(1)
        expect(layersOf(compiled, 0.9)).toHaveLength(1)
        expect(draw(compiled, 0.9)(100, 50)[0]).toBeLessThan(3)
    })

    it('keeps the fade of each node as the default', async () => {
        const same = await make(), marks = await make('marks')
        for (let time = 0; time < same.duration; time += 0.05) expect(frameToSvg(same.frame(time))).toBe(frameToSvg(marks.frame(time)))
        expect(layersOf(same, 1.9)).toHaveLength(0)
        expect(() => narrated({ timing, scenes: {}, sceneFade: 'all' as never })).toThrow('sceneFade must be marks, picture or cut')
    })
})

it.runIf(process.env.VIZMATIC_BROWSER_TESTS === '1')('paints layers on a canvas as the SVG does', async () => {
    const compiled = await make((s) => {
        s.add(rect(W, H, { fill: '#304050', stroke: null }))
        s.add(layer(red().at(-40, 0), blue().at(-40, 0)).opacity(0.5))
        s.add(layer(red().set('blend', 'screen').at(40, 0), circle(20, { fill: '#ffff00', stroke: null }).at(60, 10)).opacity(0.8).blur(5))
        s.add(layer(rect(120, 40, { fill: '#ffffff', stroke: null })).matte(circle(24, { fill: radialGradient([0, 0], 24, ['#000000', '#00000000']), stroke: null })).at(0, -30))
        s.add(layer(rect(60, 20, { fill: '#00ff00', stroke: null })).matte(circle(8, { fill: '#000000', stroke: null }), { invert: true }).set('blend', 'multiply').at(0, 36).rotate(0.1))
        // A fill and a stroke are one mark for a blend.
        s.add(rect(30, 20, { fill: '#808000', stroke: '#8080ff', width: 12 }).set('blend', 'screen').at(-80, 34))
        // A mark outside the frame that a blur brings in.
        s.add(rect(30, 30, { fill: '#ff00ff', stroke: null }).at(-118, -40).blur(8))
    })
    const frame = compiled.frame(0.5)
    const bundled = await build({ entryPoints: ['src/stage/display.ts'], bundle: true, write: false, format: 'iife', globalName: 'renderer', platform: 'browser', target: 'es2022' })
    const browser = await chromium.launch({ headless: true, timeout: 10_000 })
    try {
        const page = await browser.newPage()
        await page.addScriptTag({ content: bundled.outputFiles[0]!.text })
        const serialized = JSON.stringify(frame, (key, value) => (key === 'node' ? undefined : value instanceof Float64Array ? Array.from(value) : value))
        // The same canvases serve the second frame, so what the first one left there must not show.
        const [native, again, taps] = await page.evaluate((text) => {
            const { paintFrame } = (globalThis as unknown as { renderer: typeof import('../src/stage/display') }).renderer
            // A path and its stroke share their coordinates, as they do after the transport of a frame to the page.
            const frame = JSON.parse(text, (_, value) => (value?.kind === 'path' ? { ...value, strokePath: value.path.map((ring: object) => ({ ...ring })) } : value))
            const read = (filter: boolean) => {
                const ctx = new OffscreenCanvas(frame.width, frame.height).getContext('2d', { willReadFrequently: true })!
                // A browser with no canvas filter blurs in another way.
                const target = filter ? ctx : new Proxy(ctx, { has: (o, key) => key !== 'filter' && key in o, get: (o, key) => { const value = Reflect.get(o, key); return typeof value === 'function' ? value.bind(o) : value }, set: (o, key, value) => Reflect.set(o, key, value) })
                paintFrame(target, frame, 1)
                return Array.from(ctx.getImageData(0, 0, frame.width, frame.height).data)
            }
            return [read(true), read(true), read(false)]
        }, serialized)
        // A blur can round another way when its canvas is larger.
        expect(Math.max(...again!.map((value, i) => Math.abs(value - native![i]!)))).toBeLessThanOrEqual(2)
        const reference = new Resvg(frameToSvg(frame)).render().pixels
        const worst = (pixels: number[]) => {
            let sum = 0, high = 0
            pixels.forEach((value, i) => { const off = Math.abs(value - reference[i]!); sum += off; high = Math.max(high, off) })
            return { mean: sum / pixels.length, high }
        }
        // resvg blurs with boxes, and the browser with a Gaussian, so a soft edge is some levels apart.
        const edge = (34 + 50) * W * 4 + (20 - 12) * 4
        for (let i = 0; i < 3; i++) expect(Math.abs(native![edge + i]! - reference[edge + i]!)).toBeLessThan(6)
        expect(worst(native!).mean).toBeLessThan(1.3)
        expect(worst(taps!).mean).toBeLessThan(1.6)
    } finally {
        await browser.close()
    }
}, 30_000)
