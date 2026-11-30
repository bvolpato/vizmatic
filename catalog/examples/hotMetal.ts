import { cameraPath, definePart, film, shader } from 'vizmatic/stage'
import { hotMetal, studio } from 'vizmatic/parts'

/** Three bars from the furnace: yellow, dark red, and orange. They cool, and the light of each one is on what is near. */
const bars = definePart({
    name: 'bars', kind: 'thing', bound: [[-0.22, -0.09, 0], [0.22, 0.09, 0.13]],
    at: [{ at: [-0.18, 0.12, 0], turn: 0.5 }, { at: [0.22, 0.08, 0], turn: -0.25 }, { at: [0.02, 0.02, 0.125], turn: 0.12 }],
    each: { warm: [1, 0.10, 0.45] },
    skins: { white: hotMetal({ heat: (t) => 0.92 - 0.02 * t, crust: 0.35 }), dark: hotMetal({ heat: (t) => 0.5 - 0.02 * t, crust: 0.55, seed: 3 }), orange: hotMetal({ heat: (t) => 0.72 - 0.02 * t, seed: 2 }) },
    glsl: `
    float map(vec3 p) { return sdRoundBox(p - vec3(0.0, 0.0, 0.06), vec3(0.20, 0.068 - 0.28 * (p.z - 0.06), 0.06), 0.014) * 0.9; }
    vec3 glowOn(vec3 p, vec3 n) {
        vec3 d = vec3(clamp(p.x, -0.17, 0.17), 0.0, 0.05) - p;
        return vec3(1.0, 0.36, 0.08) * warm * 0.085 * max(dot(n, normalize(d)) + 0.2, 0.0) / (0.006 + dot(d, d));
    }
    Surface skin(vec3 p, float id, inout vec3 n) {
        if (nth == 0) return white(p, n);
        if (nth == 1) return dark(p, n);
        return orange(p, n);
    }`,
})

export default film({ fps: 30, bloom: 0, background: '#1a1614' }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.4, -1.75, 0.66], target: [0.02, 0.05, 0.09], lens: 3000, aperture: 0.006, focus: [0.02, -0.03, 0.12] }], [6, { eye: [0.15, -1.65, 0.6], target: [0.02, 0.05, 0.09] }]]),
        parts: [studio({ light: 'evening', sun: 0, wall: '#3d3630', floor: '#4c443d' }), bars],
    }))
    s.wait(6)
})
