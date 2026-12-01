// still: 2.6
import { cameraPath, film, hash, shader } from 'vizmatic/stage'
import { studio, thingGrid } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, shader: { vignette: 0.22 } }, (s) => {
    // 50,257 plates, one for each token. A wave of light runs out over them, and some stay lit.
    s.add(shader({
        camera: cameraPath([[0, { eye: [1.6, -3.4, 1.1], target: [0, -1.2, 0], lens: 1900, aperture: 0.004 }], [5, { eye: [3.2, -9.5, 3.6], target: [0, 0, 0], aperture: 0.008 }]]),
        parts: [
            studio({ light: 'evening', size: 4, wall: '#34343b', floor: '#26262b', sun: 0.2 }),
            thingGrid({
                count: 50257, pitch: 0.05, wide: 0.8, colors: ['#7d838d', '#ffb04a'], tone: Array.from({ length: 50257 }, (_, n) => (hash(n, 5) > 0.975 ? 1 : 0)),
                high: (t, i, j) => 0.014 + 0.05 * Math.exp(-(((Math.hypot(i - 112, j - 60) - t * 34) / 5) ** 2)),
                lit: (t, i, j, n) => (hash(n, 5) > 0.975 ? 2.4 * Math.min(1, Math.max(0, t * 34 - Math.hypot(i - 112, j - 60)) / 8) : 0),
            }),
        ],
    }))
    s.wait(5)
})
