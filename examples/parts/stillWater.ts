import { cameraPath, definePart, film, shader, swing } from 'vizmatic/stage'
import { castBell, coatFigure, stillWater } from 'vizmatic/parts'

/** A part of this film: two posts that stand in the water, and a beam. The three bells hang from it. */
const beam = definePart({
    name: 'beam', kind: 'thing', bound: [[-2.75, -0.2, -0.4], [2.75, 0.2, 2.5]], step: 0.8,
    glsl: `
    float map(vec3 p) {
        vec3 q = vec3(abs(p.x) - 2.3, p.yz), r = vec3(abs(abs(p.x - 1.5 * floor(p.x / 1.5 + 0.5)) - 0.05), p.y, p.z);
        float wood = min(sdBox(p - vec3(0.0, 0.0, 2.02), vec3(2.62, 0.085, 0.105)), sdBox(q - vec3(0.0, 0.0, 0.8), vec3(0.085, 0.085, 1.45)));
        float iron = abs(p.x) < 1.8 ? sdBox(r - vec3(0.0, 0.0, 1.98), vec3(0.012, 0.093, 0.17)) : 1.0;
        return min(wood - 0.012 - 0.016 * tile(p * vec3(1.0, 5.0, 1.0)).x, iron);
    }
    Surface skin(vec3 p, float id, inout vec3 n) {
        float w = footprint(away), grain = tile(vec3(p.x * 1.2, p.y * 9.0, p.z * 2.2), w * 9.0).x, damp = smoothstep(0.75, 0.15, p.z);
        n = normalize(n + 0.10 * vec3(grain, tile(p * 7.0, w * 7.0).y, grain) * fine(away, 0.05));
        return surface(vec3(0.060, 0.048, 0.038) * (1.0 + 0.9 * grain) * (1.0 - 0.6 * damp), 0.75 - 0.45 * damp);
    }`,
})

export default film({ fps: 30, bloom: 0, background: '#101418', shader: { grain: 0.05, vignette: 0.22, shutter: 1 / 60 } }, (s) => {
    s.add(shader({
        camera: cameraPath([
            [0, { eye: [1.5, -8.8, 1.2], target: [0.1, 0.4, 0.78], lens: 1900, aperture: 0.012, focus: [0, -0.4, 1.2] }],
            [10, { eye: [0.7, -7.7, 1.15], target: [0.05, 0.4, 0.8] }],
        ]),
        parts: [
            stillWater({ light: 'gold', fog: 0.75, sun: [0.30, 0.94, 0.125] }),
            castBell({ words: ['ANNA', 'MARIA', 'CLARA'], height: 0.72, at: (t) => [-1.5, 0, 1.5].map((x, i) => ({ at: [x, 0, 1.0], swing: swing(t, 1.2 + i * 0.9, { size: 0.16, life: 4 }), green: [0.5, 0.9, 0.2][i]! })) }),
            beam,
            coatFigure({ at: [{ at: [-0.5, -1.3, -0.14], turn: -0.2 }] }),
        ],
    }))
    s.wait(10)
})
