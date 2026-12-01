// still: 1.06
import { cameraPath, film, shader, swing } from 'vizmatic/stage'
import { castBell, flyingDrops, lensBurst, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#0d0b0a', shader: { vignette: 0.2 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.5, -2.1, 0.5], target: [0.04, 0, 0.3], lens: 2400, aperture: 0.01, focus: [0, -0.15, 0.2] }], [3, { eye: [0.35, -2.0, 0.48], target: [0.04, 0, 0.3] }]]),
        parts: [
            studio({ light: 'evening', wall: '#4d4641', floor: '#3b3531', sun: 0.5 }),
            castBell({ words: ['NOVA'], height: 0.45, at: (t) => [{ at: [-0.1, 0, 0.02], swing: swing(t, 1, { size: 0.05 }) }] }),
            // It is struck at 1 s.
            lensBurst({ from: [0.15, -0.06, 0.12], at: 1 }),
            flyingDrops({ kind: 'sparks', from: [0.15, -0.06, 0.12], way: [1, -0.2, 0.5], at: 1, floor: 0 }),
        ],
    }))
    s.wait(3)
})
