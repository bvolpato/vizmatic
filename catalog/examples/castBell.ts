import { cameraPath, film, shader } from 'vizmatic/stage'
import { castBell, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#d9d2c8' }, (s) => {
    // The same bell when it is new, and when it is old.
    const bells = castBell({ words: ['AURORA', 'VESPER', 'NOCTIS'], height: 0.38, at: [{ at: [-0.52, 0.08, 0], turn: 0.12, green: 0.05 }, { at: [0, 0, 0], green: 0.45 }, { at: [0.52, 0.12, 0], turn: -0.12, green: 0.95 }] })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.4, -2.5, 0.62], target: [0.02, 0.1, 0.26], lens: 2500, aperture: 0.01, focus: [0, -0.15, 0.2] }], [6, { eye: [0.05, -2.25, 0.56], target: [0, 0.1, 0.26] }]]),
        parts: [studio(), bells],
    }))
    s.wait(6)
})
