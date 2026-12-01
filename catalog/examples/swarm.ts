// still: 2.12
import { cameraPath, film, shader } from 'vizmatic/stage'
import { studio, swarm } from 'vizmatic/parts'

const scores = [1.2, 8.0, 0.7, 0.8, 2.2, 0.3, 2.5], sums = scores.map((_, k) => scores.slice(0, k + 1).reduce((a, b) => a + b, 0))

export default film({ fps: 30, bloom: 0, background: '#0d0b0a', shader: { vignette: 0.25 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [-0.5, -2.4, 0.42], target: [0, 0, 0.26], lens: 2500, aperture: 0.012, focus: [0, 0, 0.25] }], [4.5, { eye: [0.4, -2.3, 0.36], target: [0, 0, 0.26] }]]),
        parts: [
            studio({ light: 'evening', wall: '#4b4849', floor: '#3c393a', sun: 0.4, gloss: 0.7 }),
            swarm({
                letters: { weight: 700 },
                stops: [
                    { shape: 'scores', to: [0, 0, 0.25], size: 0.2, leave: 1.2, colors: ['#ffd68a', '#ff9d3f'] },
                    // Each score becomes a bar that is as high as it is. Each of the many has a score, a place across and a height.
                    { shape: (i, n) => { const k = sums.findIndex((sum) => i / n < sum / sums.at(-1)!), high = scores[k]! * 0.055; return [(k - 3) * 0.17 + 0.11 * (((i * 0.618034) % 1) - 0.5), 0.05 * (((i * 0.3247) % 1) - 0.5), 0.01 + high * ((i * 0.7548777) % 1)] }, to: [0, 0, 0], arrive: 2.8, colors: ['#ff9d3f', '#ff5f7e', '#6a8dff', '#62c8ff'] },
                ],
            }),
        ],
    }))
    s.wait(4.5)
})
