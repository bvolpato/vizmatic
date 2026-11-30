import { cameraPath, definePart, film, shader } from 'vizmatic/stage'
import { studio } from 'vizmatic/parts'

/** Things of this film: plain forms of porcelain, lacquer and brass. They share the code, and `kind` says which form each one has. */
const forms = definePart({
    name: 'forms', kind: 'thing', bound: [[-0.17, -0.17, 0], [0.17, 0.17, 0.42]],
    at: [[-0.36, 0.06, 0], [-0.06, 0.26, 0], [0.22, -0.02, 0], [0.5, 0.2, 0], [-0.06, -0.22, 0]],
    each: { kind: [0, 1, 2, 3, 4], color: ['#f1ece3', '#c7a15a', '#b4232c', '#f1ece3', '#24385e'], metal: [0, 1, 0, 0, 0], rough: [0.16, 0.24, 0.2, 0.55, 0.18] },
    glsl: `
    float map(vec3 p) {
        if (kind < 0.5) return sdSphere(p - vec3(0.0, 0.0, 0.15), 0.15);
        if (kind < 1.5) return sdCylinder(p - vec3(0.0, 0.0, 0.18), 0.09, 0.17) - 0.008;
        if (kind < 2.5) return sdRoundBox(p - vec3(0.0, 0.0, 0.10), vec3(0.10), 0.012);
        if (kind < 3.5) return sdCone(p - vec3(0.0, 0.0, 0.20), 0.13, 0.0, 0.19) - 0.008;
        return sdTorus(p - vec3(0.0, 0.0, 0.032), 0.075, 0.032);
    }
    Surface skin(vec3 p, float id, inout vec3 n) { return surface(color, rough + 0.06 * tile(p * 30.0, footprint(away) * 30.0).x, metal); }`,
})

export default film({ fps: 30, bloom: 0, background: '#d9d2c8' }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.55, -2.35, 0.78], target: [0.05, 0.1, 0.17], lens: 2450, aperture: 0.012, focus: [0.1, 0, 0.15] }], [6, { eye: [0.2, -2.15, 0.7], target: [0.05, 0.1, 0.18] }]]),
        parts: [studio({ light: 'evening' }), forms],
    }))
    s.wait(6)
})
