// still: 1.17
import { cameraPath, definePart, film, shader } from 'vizmatic/stage'
import { flyingDrops, hotMetal, metalSkin, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#0d0b0a', shader: { vignette: 0.2 } }, (s) => {
    const anvil = definePart({
        name: 'anvil', kind: 'thing', bound: [[-0.3, -0.16, 0], [0.3, 0.16, 0.2]], skin: metalSkin({ kind: 'iron', age: 0.2 }),
        glsl: 'float map(vec3 p) { return sdRoundBox(p - vec3(0.0, 0.0, 0.095), vec3(0.28, 0.14, 0.095), 0.012); }',
    })
    const bar = definePart({
        name: 'bar', kind: 'thing', bound: [[-0.5, -0.06, -0.06], [0.3, 0.06, 0.06]], at: [{ at: [-0.06, -0.03, 0.222], turn: 0.16 }], skin: hotMetal({ heat: 0.74 }),
        glsl: `float map(vec3 p) { return sdRoundBox(p - vec3(-0.10, 0.0, 0.0), vec3(0.36, 0.034, 0.030), 0.008); }
        vec3 glowOn(vec3 p, vec3 n) { return vec3(1.0, 0.34, 0.07) * 0.5 * exp(-sdBox(p - vec3(-0.10, 0.0, 0.0), vec3(0.36, 0.034, 0.030)) / 0.06); }`,
    })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.5, -1.75, 0.5], target: [0.02, 0, 0.27], lens: 2500, aperture: 0.012, focus: [0, -0.05, 0.25] }], [3, { eye: [0.38, -1.7, 0.47], target: [0.02, 0, 0.27] }]]),
        parts: [
            studio({ light: 'evening', wall: '#4d4641', floor: '#3b3531', sun: 0.4 }), anvil, bar,
            flyingDrops({ from: [-0.15, 0, 0.26], wide: [0.3, 0.04, 0.01] }), // embers
            flyingDrops({ kind: 'sparks', from: [0.1, -0.03, 0.26], at: [1, 2.2], count: 260, reach: 0.7, floor: 0 }),
            flyingDrops({ kind: 'motes', from: [0, -0.4, 0.4], wide: [0.9, 0.8, 0.4] }),
        ],
    }))
    s.wait(3)
})
