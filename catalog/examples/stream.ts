// still: 2
import { cameraPath, film, shader } from 'vizmatic/stage'
import { block, flyingDrops, stream, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#0d0b0a', shader: { vignette: 0.2 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.3, -2.3, 0.62], target: [0, 0, 0.2], lens: 2650, aperture: 0.01, focus: [0, 0, 0.2] }], [4, { eye: [0.12, -2.2, 0.56], target: [0, 0, 0.2] }]]),
        parts: [
            studio({ light: 'evening', wall: '#4b4849', floor: '#3c393a', sun: 0.45 }),
            block({ words: ['rabbit', 'The'], color: '#efe9de', ink: '#a3242c', at: [{ at: [-0.56, 0, 0], turn: 0.12 }, { at: [0.56, 0, 0], turn: -0.12 }] }),
            // The value of the first token goes to the second one: a band of threads for each number.
            stream({ from: [-0.56, -0.02, 0.15], to: [0.56, -0.02, 0.15], values: [-0.12, -0.11, 0.22, 0.08], amount: 0.96, at: 0.5, arrive: 1.8, until: 3.2 }),
            flyingDrops({ kind: 'motes', from: [0, -0.3, 0.4], wide: [1, 0.8, 0.4] }),
        ],
    }))
    s.wait(4.5)
})
