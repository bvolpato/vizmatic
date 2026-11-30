import { film, letters, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [-1, -6, 1.5], target: [0, 0, 0.9], lens: 2000 },
        textures: { word: letters('MMXXVI', { font: 'serif', size: 0.5 }) },
        glsl: `
        float map(vec3 p) { return min(carve(sdBox(p - vec3(0.0, 0.2, 0.9), vec3(1.7, 0.2, 0.8)), word(p.xz - vec2(0.0, 0.9)), p.y, 0.12), p.z); }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.7, -0.5, 0.5));
            Hit hit = march(ray, 40.0);
            if (!hit.found) return vec3(0.1, 0.14, 0.2);
            Surface s = surface(vec3(0.55, 0.5, 0.42), 0.8);
            return shade(s, hit, ray, toSun, vec3(2.0)) * shadow(hit.p, toSun) + s.color * 0.2 * occlusion(hit.p, hit.n);
        }`,
    }))
    s.wait(2)
})
