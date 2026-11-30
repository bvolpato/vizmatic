import { cameraPath, definePart, film, letters, shader } from 'vizmatic/stage'
import { paperSkin, studio, woodSkin } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#b59f86' }, (s) => {
    /** Three sheets on a table: a letter that curls, brown paper, and an old page. The ink of the letter is over the skin. */
    const sheets = definePart({
        name: 'sheets', kind: 'thing', bound: [[-0.17, -0.12, -0.002], [0.17, 0.12, 0.08]], steps: 90, step: 0.75,
        at: [{ at: [-0.02, -0.02, 0.011], turn: 0.16 }, { at: [0.12, 0.12, 0.005], turn: -0.35, scale: 1.1 }, { at: [-0.22, 0.10, 0.002], turn: 0.55, scale: 1.05 }],
        skins: { rag: paperSkin({ fibers: 0.7 }), brown: paperSkin({ color: '#a98457', seed: 2 }), old: paperSkin({ age: 0.9, seed: 3 }) },
        textures: { words: letters('Dear Ada,\nthe engine runs.', { font: 'serif', italic: true, weight: 700, size: 0.018, leading: 2.1, align: 'left' }) },
        glsl: `
        float lift(vec2 q) { float a = nth == 0 ? max(0.0, dot(q - vec2(0.06, 0.02), normalize(vec2(0.8, 0.5)))) : 0.0; return 3.4 * a * a + 0.0012 * sin(q.x * 22.0 + float(nth)) * sin(q.y * 19.0); }
        float edge(vec2 q) { return sdBox(q, vec2(0.145, 0.10)) + 0.0006 * tile(vec3(q * 70.0, float(nth))).x + 0.0004 * tile(vec3(q * 300.0, 0.3)).x; }
        float map(vec3 p) { return max(abs(p.z - lift(p.xy)) - 0.0005, edge(p.xy)); }
        float shadowMap(vec3 p) { float z = p.z - lift(p.xy); return max(abs(z + 0.004) - 0.0045, edge(p.xy)); }
        Surface skin(vec3 p, float id, inout vec3 n) {
            if (nth == 1) return brown(p, n);
            if (nth == 2) return old(p, n);
            Surface s = rag(p, n);
            float w = footprint(away);
            s.color = mix(s.color, vec3(0.020, 0.022, 0.045), 0.94 * smoothstep(w, -w, words(p.xy + vec2(0.02, -0.02)) - 0.0003 + 0.0006 * tile(p * 500.0).x));
            return s;
        }`,
    })
    const table = definePart({ name: 'table', kind: 'thing', bound: [[-2, -2, -0.06], [2, 2, 0.001]], skin: woodSkin({ plank: 0.19, age: 0.75 }), glsl: 'float map(vec3 p) { return sdBox(p - vec3(0.0, 0.0, -0.03), vec3(1.9, 1.9, 0.03)); }' })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.12, -0.92, 0.52], target: [0.0, 0.03, 0.01], lens: 2900, aperture: 0.003, focus: [0, -0.06, 0.012] }], [6, { eye: [0.02, -0.82, 0.47], target: [0, 0.03, 0.01] }]]),
        parts: [studio(), table, sheets],
    }))
    s.wait(6)
})
