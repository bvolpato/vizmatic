// still: 1.6
// The sheet of trees is in ./plates/ beside the film: `vizmatic catalog example cards --out alley.ts` draws it, in a folder of its own.
// For another kind of tree, draw it again: npx tsx plates.mjs. A film does not do it, because a preview runs it in a browser.
//     import { renderPlates } from 'vizmatic/stage/export'
//     import { plates } from './alley.ts' // This film.
//     await renderPlates(new URL('./plates/', import.meta.url), plates, { width: 2880 })
import { cameraPath, css, definePart, film, hours, mixColor, parseColor, shader } from 'vizmatic/stage'
import { cards, coatFigure, farWorld, flyingDrops } from 'vizmatic/parts'

const trees = cards.trees({ kinds: ['apple'] })
export const plates = trees.plates

// Dusk in autumn goes over to a night with snow.
const day = hours([[0, { hour: 'dusk', fog: 0.2 }], [5, { hour: 'night', fog: 0.2 }]], { seconds: 4 }), winter = (t: number) => { const u = Math.min(1, Math.max(0, (t - 2.5) / 5)); return u * u * (3 - 2 * u) }
const alley = [-2.6, 2.6].flatMap((x) => cards.row({ n: [1, 9], gap: [3, 3.4], at: [x, -2, 0] })), poles = [[-1.3, 0, 2.1], [1.4, 4, 2.2], [-1.3, 8, 2.1], [1.4, 13, 2.2], [-1.3, 18, 2.2]] as const
const bulbs = definePart({ name: 'bulbs', kind: 'thing', bound: 0.08, at: poles, glsl: 'float map(vec3 p) { return length(p) - 0.07; }\nSurface skin(vec3 p, float id, inout vec3 n) { return Surface(vec3(0.0), 1.0, 0.0, vec3(9.0, 5.6, 2.4)); }' })

export default film({ fps: 30, bloom: 0.1 }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [-0.3, -9.6, 1.7], target: [0.2, 10, 1.9], lens: 1400 }], [10, { eye: [0.3, -7.6, 1.7], target: [0.2, 10, 1.9] }]]), exposure: day.uniforms.exposure,
        parts: [
            farWorld({ light: day, ground: (t) => css(mixColor(parseColor('#4c5a2c'), parseColor('#98a2b2'), winter(t))) }), bulbs, coatFigure({ at: [{ at: [0.3, 1, 0] }] }),
            cards({ ...trees.from(new URL('./plates/', import.meta.url)), texels: 2240, at: alley, season: (t) => 0.8 + 0.22 * winter(t), lamps: poles.map((at) => ({ at, color: [2.2, 1.35, 0.55] as const, reach: 6 })) }),
            flyingDrops({ kind: 'snow', at: 4, from: [0, 0, 3], wide: [6, 8, 3.5], size: 0.4, strength: 0.6 }),
        ],
    }))
    s.wait(10)
})
