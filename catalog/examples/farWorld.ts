// still: 3
// The pictures are in ./plates/ beside the film: `vizmatic catalog example farWorld --out lake.ts` draws them, in a folder of their own.
// After a change of the hours or of the lake, draw them again: npx tsx plates.mjs. A film does not do it, because a preview runs it in a browser.
//     import { renderPlates } from 'vizmatic/stage/export'
//     import { plates } from './lake.ts' // This film.
//     await renderPlates(new URL('./plates/', import.meta.url), plates, { width: 1280 })
import { cameraPath, film, hours, shader } from 'vizmatic/stage'
import { coatFigure, farWorld } from 'vizmatic/parts'

const day = hours([[0, { hour: 'dawn', sun: [1.35, 0.82, 0.52], sky: [0.26, 0.34, 0.5], low: [0.68, 0.55, 0.52], toSun: [0.8, 0.52, 0.16] }]])
const lake = farWorld.landscape({ hours: day, gap: [12, 46] })
export const plates = lake.plates

export default film({ fps: 30, bloom: 0, shader: { grain: 0.03, vignette: 0.18 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [-1.5, -8, 1.75], target: [-0.6, 0, 2.2], lens: 1680, focus: [0, 0, 1] }], [6, { eye: [1.5, -8, 1.75], target: [0.6, 0, 2.2], focus: [0, 0, 1] }]]),
        exposure: 1.05, parts: [farWorld(lake.from(new URL('./plates/', import.meta.url), { texels: 1280 })), coatFigure({ at: [{ at: [0.4, 0, 0], turn: 0.3 }] })],
    }))
    s.wait(6)
})
