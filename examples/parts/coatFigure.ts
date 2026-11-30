import { cameraPath, film, shader } from 'vizmatic/stage'
import { coatFigure, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#8d7f74' }, (s) => {
    // Three persons wait. Each one breathes, shifts its weight and looks around in its own rhythm.
    const persons = coatFigure({ at: [{ at: [-0.85, 0.1, 0], turn: -0.2 }, { at: [0, 0.3, 0], turn: 0.25, head: 'hat', color: '#4a3a2c' }, { at: [0.82, 0, 0], turn: 0.9, head: 'hair', color: '#5b1f24' }] })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.7, -4.9, 1.5], target: [0, 0.1, 0.95], lens: 2150, aperture: 0.012, focus: [0, -0.1, 1] }], [8, { eye: [0.2, -4.4, 1.5], target: [0, 0.1, 0.97] }]]),
        parts: [studio({ light: 'evening', size: 3 }), persons],
    }))
    s.wait(8)
})
