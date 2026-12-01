// still: 3
import { cameraPath, film, hours, shader } from 'vizmatic/stage'
import { renderPlates } from 'vizmatic/stage/export'
import { coatFigure, farWorld } from 'vizmatic/parts'

const day = hours([[0, { hour: 'dawn', sun: [1.35, 0.82, 0.52], sky: [0.26, 0.34, 0.5], low: [0.68, 0.55, 0.52], toSun: [0.8, 0.52, 0.16] }]]), lake = farWorld.landscape({ hours: day, gap: [12, 46] }), plates = new URL('./plates/', import.meta.url)
// The first run draws the pictures beside the film, in some seconds. What is there stays.
await renderPlates(plates, lake.plates, { width: 1280, version: false })

export default film({ fps: 30, bloom: 0, shader: { grain: 0.03, vignette: 0.18 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [-1.5, -8, 1.75], target: [-0.6, 0, 2.2], lens: 1680, focus: [0, 0, 1] }], [6, { eye: [1.5, -8, 1.75], target: [0.6, 0, 2.2], focus: [0, 0, 1] }]]),
        exposure: 1.05, parts: [farWorld(lake.from(plates, { texels: 1280 })), coatFigure({ at: [{ at: [0.4, 0, 0], turn: 0.3 }] })],
    }))
    s.wait(6)
})
