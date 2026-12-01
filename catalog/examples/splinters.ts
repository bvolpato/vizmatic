// still: 1.22
import { film, shader } from 'vizmatic/stage'
import { dustPuffs, splinters, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0.15 }, (s) => {
    s.add(shader({
        camera: { eye: [0.2, -2.6, 0.95], target: [0, 0, 0.45], lens: 2000 },
        parts: [
            studio({ light: 'evening', size: 1.6, wall: '#2c4a50', floor: '#23363a', sun: 0.35 }),
            // It cracks, flies, lies on the floor, and comes back with its word.
            splinters({ of: { at: [0, 0, 0.5], size: [1.3, 0.09, 0.8], color: '#4fd6e0', lit: 0.25, word: 'cache' }, words: ['cache'], at: 1, crack: 0.5, back: 4, many: 130, floor: 0, from: [-0.2, -0.2, 0.55] }),
            dustPuffs({ kind: 'break', at: 1, from: [-0.2, 0, 0.5], reach: 0.35, colors: '#9fd8e8' }),
        ],
    }))
    s.wait(6)
})
