import { cameraPath, definePart, film, letters, shader } from 'vizmatic/stage'
import { burnEdge, paperSkin, studio, woodSkin } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#171311' }, (s) => {
    /** A sheet that burns from its right side, and an oak board with a brand. */
    const sheet = definePart({
        name: 'sheet', kind: 'thing', bound: [[-0.2, -0.14, -0.012], [0.2, 0.14, 0.05]], steps: 120, step: 0.6, at: [{ at: [-0.17, 0.03, 0.012], turn: 0.2 }],
        skins: { burn: burnEdge({ way: [-1, 0.3, 0], gone: (t) => -0.10 + 0.012 * t, skin: paperSkin({ age: 0.4 }) }) },
        glsl: `
        float lift(vec2 q) { float a = max(0.0, q.x - 0.02); return 1.1 * a * a + 0.003 * sin(q.x * 14.0) * sin(q.y * 12.0); }
        float map(vec3 p) { float d = max(abs(p.z - lift(p.xy)) - 0.0005, sdBox(p.xy, vec2(0.18, 0.12)) + 0.0007 * tile(vec3(p.xy * 90.0, 0.3)).x); return d < 0.01 ? max(d, -burn_front(p)) : d; }
        float shadowMap(vec3 p) { return max(max(abs(p.z - lift(p.xy) + 0.002) - 0.0025, sdBox(p.xy, vec2(0.18, 0.12))), -burn_front(p)); }
        vec3 glowOn(vec3 p, vec3 n) { float f = burn_front(vec3(p.xy, 0.0)), y = smoothstep(0.16, 0.08, abs(p.y)); return vec3(1.0, 0.36, 0.08) * 0.55 * y * exp(-abs(f) / 0.035) * exp(-abs(p.z) / 0.1); }
        Surface skin(vec3 p, float id, inout vec3 n) { return burn(p, n); }`,
    })
    const board = definePart({
        name: 'board', kind: 'thing', bound: [[-0.17, -0.1, 0], [0.17, 0.1, 0.04]], at: [{ at: [0.24, -0.03, 0], turn: -0.22 }],
        skin: burnEdge({ mark: letters('OAK', { font: 'serif', weight: 700, size: 0.07, tracking: 0.04 }), gone: 0.001, ember: 0.8, skin: woodSkin() }),
        glsl: 'float map(vec3 p) { return sdRoundBox(p - vec3(0.0, 0.0, 0.018), vec3(0.16, 0.085, 0.018), 0.004); }',
    })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.16, -1.15, 0.7], target: [0.04, 0.0, 0.01], lens: 3000, aperture: 0.004, focus: [0.05, -0.04, 0.02] }], [6, { eye: [0.06, -1.08, 0.66], target: [0.04, 0.0, 0.01] }]]),
        parts: [studio({ light: 'evening', sun: 0.25, wall: '#5a4d42', floor: '#57493e' }), sheet, board],
    }))
    s.wait(6)
})
