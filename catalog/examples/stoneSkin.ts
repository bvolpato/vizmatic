import { cameraPath, definePart, film, shader } from 'vizmatic/stage'
import { stoneSkin, studio } from 'vizmatic/parts'

/** Four piers. The map of the first one has the relief of its stone, so its joints throw shadows. */
const piers = definePart({
    name: 'piers', kind: 'thing', bound: [[-0.48, -0.33, 0], [0.48, 0.33, 1.23]], steps: 100,
    at: [-1.62, -0.54, 0.54, 1.62].map((x, i) => ({ at: [x, 0.15 * Math.abs(i - 1.5), 0] as const, turn: -0.5 })),
    skins: { ashlar: stoneSkin({ kind: 'ashlar', bump: 0.5 }), brick: stoneSkin({ kind: 'brick' }), concrete: stoneSkin({ kind: 'concrete', age: 0.6 }), glaze: stoneSkin({ kind: 'tile' }) },
    glsl: `
    float map(vec3 p) {
        vec3 q = p - vec3(0.0, 0.0, 0.6), a = abs(q) / vec3(0.45, 0.30, 0.60), n = a.x > a.y && a.x > a.z ? vec3(1.0, 0.0, 0.0) : a.y > a.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
        float d = sdRoundBox(q, vec3(0.45, 0.30, 0.60), 0.004);
        return nth == 0 && d < 0.02 ? (d + ashlar_relief(p, n)) * 0.75 : d;
    }
    Surface skin(vec3 p, float id, inout vec3 n) {
        if (nth == 0) return ashlar(p, n);
        if (nth == 1) return brick(p, n);
        if (nth == 2) return concrete(p, n);
        return glaze(p, n);
    }`,
})

export default film({ fps: 30, bloom: 0, background: '#d9d2c8' }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [1.2, -7.4, 1.9], target: [0.03, 0.1, 0.62], lens: 2750, aperture: 0.016, focus: [0, -0.3, 0.6] }], [6, { eye: [0.4, -7.0, 1.75], target: [0, 0.1, 0.62] }]]),
        parts: [studio({ size: 3 }), piers],
    }))
    s.wait(6)
})
