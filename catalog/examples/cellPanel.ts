// still: 3
import { cameraPath, film, seededRandom, shader, smoothstep } from 'vizmatic/stage'
import { block, cellPanel, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, shader: { vignette: 0.2 } }, (s) => {
    const random = seededRandom(2), list = () => Float32Array.from({ length: 768 }, () => (random() + random() + random() - 1.5) * (random() + random()) * 0.9), words = ['The', 'robin', 'sings']
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.9, -2.7, 0.75], target: [0, 0, 0.26], lens: 1900, aperture: 0.01, focus: [0, -0.1, 0.25] }], [5, { eye: [0.35, -2.2, 0.6], target: [0, 0, 0.26], focus: [0, -0.1, 0.25] }]]),
        parts: [
            studio({ light: 'evening', wall: '#4a4a50', floor: '#37373b', sun: 0.3 }),
            cellPanel({ values: words.map(list), width: 0.62, at: (t) => words.map((_, i) => ({ at: [(i - 1) * 0.76, 0.12 * Math.abs(i - 1), 0], turn: (1 - i) * 0.22, filled: smoothstep((t - 0.4 - i * 0.7) / 1.1) })) }),
            block({ words, ink: '#a3242c', at: words.map((_, i) => ({ at: [(i - 1) * 0.72, -0.4, 0], turn: (1 - i) * 0.16 })) }),
        ],
    }))
    s.wait(5)
})
