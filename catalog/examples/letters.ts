import { film, letters, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [-1.2, -6, 1.6], target: [0, 0, 1], lens: 2000, aperture: 0.02 },
        uniforms: { sun: [-0.8, -0.5, 0.4], warm: '#ffd0a0' },
        textures: { word: letters('STONE', { font: 'serif', size: 0.55 }) },
        glsl: `
        float map(vec3 p) {
            float block = sdRoundBox(p - vec3(0.0, 0.2, 0.9), vec3(1.5, 0.3, 0.85), 0.05) + 0.015 * fbm(p * 5.0, 3);
            return min(carve(block, word(p.xz - vec2(0.0, 0.9)), p.y + 0.1, 0.1), p.z);
        }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(sun);
            Hit hit = march(ray, 40.0);
            if (!hit.found) return vec3(0.02, 0.03, 0.05);
            Surface s = surface(vec3(0.4) + 0.15 * fbm(hit.p * 7.0), 0.8);
            return shade(s, hit, ray, toSun, warm * 2.2) * shadow(hit.p, toSun) + around(s, hit, ray, vec3(0.08, 0.12, 0.2), vec3(0.1), vec3(0.04)) * occlusion(hit.p, hit.n);
        }`,
    }))
    s.wait(2)
})
