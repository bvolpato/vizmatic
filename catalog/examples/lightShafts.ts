// still: 2
import { cameraPath, film, shader } from 'vizmatic/stage'
import { coatFigure, flyingDrops, lightShafts, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#14100d', shader: { vignette: 0.2 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [1.3, -6.2, 1.2], target: [0, 0, 1.0], lens: 2000 }], [4, { eye: [0.9, -5.9, 1.2], target: [0, 0, 1.0] }]]),
        parts: [
            studio({ size: 3, light: 'evening', wall: '#5d554e', floor: '#4c453f' }),
            coatFigure({ at: [{ at: [0.2, 0, 0], turn: 0.4 }] }),
            lightShafts({ kind: 'window', from: [-3.4, 1.2, 3.4], to: [0.3, 0.1, 0.2], wide: [0.8, 1.1] }),
            flyingDrops({ kind: 'motes', from: [-0.4, 0, 1.2], wide: [1.6, 1.2, 1.2], count: 400 }),
        ],
    }))
    s.wait(4)
})
