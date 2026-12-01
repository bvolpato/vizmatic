// still: 4
import { cameraPath, film, group, hash, hours, linearGradient, Node, polyPath, rect, shader, smoothstep, type Vec } from 'vizmatic/stage'
import { coatFigure, farWorld, stillWater } from 'vizmatic/parts'

/** A ridge with a wood on it in the haze, as a drawing. Trees like those of a photo come from farWorld.landscape and renderPlates: see the guide. */
function ridge(y: number, rough: number, wood: number, color: string, haze: string, seed: number): Node {
    const wave = (x: number, k: number) => { const u = x / k + seed * 7.3, i = Math.floor(u), a = hash(i, seed), b = hash(i + 1, seed); return a + (b - a) * smoothstep(u - i) - 0.5 }
    const line: Vec[] = Array.from({ length: 961 }, (_, i) => { const x = i * 2 - 960; return [x, y - rough * (2 * wave(x, 430) + wave(x, 170) + 0.4 * wave(x, 61)) - wood * (wave(x, 17) + 0.8 * hash(i, seed) * Math.max(0, wave(x, 29) + 0.4))] })
    return group(rect(1, 1, { fill: null, stroke: null }), new Node(polyPath([...line, [960, 540], [-960, 540]], true)).fill(linearGradient([0, y - rough], [0, 40], [[0, color], [0.55, color], [1, haze]])))
}

export default film({ fps: 30, bloom: 0, shader: { grain: 0.04, vignette: 0.2 } }, (s) => {
    const day = hours([[0, 'dawn'], [6, 'gold']], { seconds: 5 }), both = (dawn: readonly [string, string], gold: readonly [string, string], draw: (color: string, haze: string) => Node) => ({ dawn: draw(...dawn), gold: draw(...gold) })
    s.add(shader({
        camera: cameraPath([[0, { eye: [-1.6, -8, 1.6], target: [0, 4, 2.1], aperture: 0.012, focus: [0, 0, 1] }], [8, { eye: [1.6, -8, 1.6], target: [0, 4, 2.1], focus: [0, 0, 1] }]]),
        exposure: day.uniforms.exposure,
        parts: [
            farWorld({
                light: day, world: stillWater({ light: day, swell: 0.1, fog: 0.25 }), bright: 1,
                layers: [
                    { at: 400, pictures: both(['#86757f', '#b3a1a6'], ['#a08a66', '#c9ae84'], (c, h) => ridge(-110, 62, 5, c, h, 3)) },
                    { at: 180, pictures: both(['#6f616c', '#a99aa0'], ['#836f4d', '#c2a87c'], (c, h) => ridge(-52, 34, 9, c, h, 5)) },
                    { at: 80, pictures: both(['#4b434d', '#93868e'], ['#5b4c34', '#ae966c'], (c, h) => ridge(-16, 17, 17, c, h, 8)) },
                ],
            }),
            coatFigure({ at: [{ at: [0.8, 0, -0.04], turn: 0.4 }] }),
        ],
    }))
    s.wait(8)
})
