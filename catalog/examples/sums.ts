// still: 3.8
import { film, shader } from 'vizmatic/stage'
import { glass, studio, sums } from 'vizmatic/parts'

// 2.6 times 6.6, less 1 times 2: what is left stands as a column, with the same area.
const m = sums({ unit: 0.16, at: [-0.85, 0, 0.25] })
const area = m.product(2.6, 6.6, { time: 0.3, seconds: 1.8, is: 17.2 }), off = m.product(1, 2, { time: 2.2, seconds: 1.2, at: [1.3, 0], color: '#ff6a4a' })
m.take(area, off, { time: 4, seconds: 1.4, is: 15.2 })
m.pour(area, { time: 6, seconds: 1.2, wide: 0.6 })

export default film({ fps: 30, bloom: 0.15 }, (s) => {
    s.add(shader({
        camera: { eye: [0.25, -2.9, 0.75], target: [0.02, 0, 0.45], lens: 2000 },
        parts: [studio({ light: 'evening', size: 1.6, wall: '#2c4a50', floor: '#23363a', sun: 0.35 }), glass({ words: m.words, at: m.pieces })],
    }))
    s.wait(8)
})
