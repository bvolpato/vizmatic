// still: 3
import { cameraPath, definePart, film, shader } from 'vizmatic/stage'
import { smokeWisps, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#0d0b0a', shader: { vignette: 0.2 } }, (s) => {
    /** Three candles that were just blown out. */
    const candles = definePart({
        name: 'candles', kind: 'thing', bound: [[-0.05, -0.05, 0], [0.05, 0.05, 0.34]], at: [[-0.16, 0.02, 0], { at: [0.02, -0.08, 0], scale: 0.72 }, { at: [0.17, 0.06, 0], scale: 0.9 }],
        uniforms: { wax: '#e9dcc3' },
        glsl: `
        vec2 map(vec3 p) {
            float top = 0.30 + 0.006 * sin(atan(p.y, p.x) * 3.0), body = sdCylinder(p - vec3(0.0, 0.0, 0.5 * top), 0.036, 0.5 * top - 0.004) - 0.004;
            body = max(body, -sdSphere(p - vec3(0.0, 0.0, 0.335), 0.042));
            return nearer(vec2(body, 0.0), vec2(sdCapsule(p, vec3(0.0, 0.0, 0.28), vec3(0.004, 0.0, 0.316), 0.0022), 1.0));
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            Surface s = surface(id > 0.5 ? vec3(0.02) : wax, id > 0.5 ? 0.9 : 0.45);
            if (id > 0.5) s.glow = vec3(3.0, 0.75, 0.09) * smoothstep(0.306, 0.316, p.z);
            return s;
        }`,
    })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.3, -1.9, 0.5], target: [0.01, 0, 0.38], lens: 2500, aperture: 0.01, focus: [0, -0.02, 0.3] }], [5, { eye: [0.15, -1.85, 0.47], target: [0.01, 0, 0.38] }]]),
        parts: [studio({ light: 'evening', wall: '#4d4641', floor: '#3b3531', sun: 0.4 }), candles, smokeWisps({ from: [[-0.156, 0.02, 0.32], [0.023, -0.08, 0.23], [0.174, 0.06, 0.285]], height: 0.42, wind: [0.02, 0, 0] })],
    }))
    s.wait(5)
})
