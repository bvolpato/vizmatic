// still: 3.2
import { film, shader } from 'vizmatic/stage'
import { glass, studio } from 'vizmatic/parts'

const warm = ['#e85d4a', '#ff9d2e', '#ffb347', '#b8791f'], cool = ['#36d6d0', '#4a63ff', '#2f8f8a', '#7b8cff']
const layers = Array.from({ length: 7 }, (_, i) => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => (k < 4 ? warm : cool)[(i * 3 + k * k) % 4]!))

export default film({ fps: 30, bloom: 0.15 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [0.8 - 0.1 * t, -2.7, 1.4], target: [0.02, 0, 0.6], lens: 2000 }),
        parts: [
            studio({ light: 'evening', size: 1.6, wall: '#2c4a50', floor: '#23363a', sun: 0.35 }),
            // The lowest ring is a lamp, and a light runs around the fifth one.
            glass({ shape: 'ring', size: [1, 0.13, 0.115], at: (t) => layers.map((cells, i) => ({ at: [0, 0, 0.16 + 0.145 * i], cells, lit: i === 0 ? 1 : 0.12, run: i === 4 ? (0.1 + 0.14 * t) % 1 : null })) }),
        ],
    }))
    s.wait(6)
})
