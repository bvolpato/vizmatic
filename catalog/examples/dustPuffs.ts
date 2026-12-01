// still: 1.3
import { cameraPath, film, shader } from 'vizmatic/stage'
import { block, dustPuffs, flyingDrops, stoneSkin, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#171311', shader: { vignette: 0.2 } }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.75, -1.9, 0.42], target: [0.02, 0, 0.16], lens: 2400, aperture: 0.008, focus: [0, -0.1, 0.1] }], [3, { eye: [0.6, -1.85, 0.4], target: [0.02, 0, 0.16] }]]),
        parts: [
            studio({ light: 'evening', wall: '#8a7d72', floor: '#796d63', sun: 0.8 }),
            // It falls, and lands at 1 s.
            block({ words: ['STONE'], relief: 'carved', skin: stoneSkin({ block: 'one' }), at: (t) => [{ at: [0, 0, Math.max(0, 4.9 * (1 - t * t))], turn: 0.15 }] }),
            dustPuffs({ at: 1, wide: [0.17, 0.12, 0] }),
            flyingDrops({ kind: 'crumbs', from: [0, 0, 0.02], wide: [0.17, 0.12, 0.01], at: 1, until: 1.05, reach: 0.3, strength: 0.4, floor: 0 }),
        ],
    }))
    s.wait(3)
})
