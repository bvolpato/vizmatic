import { cameraPath, definePart, film, shader } from 'vizmatic/stage'
import { studio, woodSkin } from 'vizmatic/parts'

/** Four sample boards that lean. They share the form, and each place wears another wood. */
const boards = definePart({
    name: 'boards', kind: 'thing', bound: [[-0.13, -0.03, 0], [0.13, 0.03, 0.62]],
    at: [-0.45, -0.15, 0.15, 0.45].map((x, i) => ({ at: [x, 0.04 * Math.abs(i - 1.5), 0.003] as const, lean: 0.16, turn: -0.16 * (i - 1.5) })),
    skins: {
        oak: woodSkin({ kind: 'oak', along: 'z' }), birch: woodSkin({ kind: 'birch', along: 'z', seed: 3 }),
        grey: woodSkin({ kind: 'weathered', along: 'z', plank: 0.12, seed: 4 }), paint: woodSkin({ kind: 'painted', along: 'z', plank: 0.12 }),
    },
    glsl: `
    float map(vec3 p) { return sdRoundBox(p - vec3(0.0, 0.0, 0.3), vec3(0.12, 0.014, 0.3), 0.004); }
    Surface skin(vec3 p, float id, inout vec3 n) {
        if (nth == 0) return oak(p, n);
        if (nth == 1) return birch(p, n);
        if (nth == 2) return grey(p, n);
        return paint(p, n);
    }`,
})

export default film({ fps: 30, bloom: 0, background: '#d9d2c8' }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.5, -2.5, 0.62], target: [0.02, 0, 0.29], lens: 2900, aperture: 0.008, focus: [0, -0.05, 0.3] }], [6, { eye: [0.1, -2.35, 0.58], target: [0, 0, 0.29] }]]),
        parts: [studio(), boards],
    }))
    s.wait(6)
})
