import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [1.2, -8 + t * 0.3, 1.5], target: [1.2, 0, 1.7], lens: 1400 }),
        glsl: `
        float map(vec3 p) { vec2 q = repeat(p.xy, vec2(2.4)); return min(length(q) - 0.16 - 0.04 * noise(p * 6.0), p.z); }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.3, 0.8, 0.5)), air = vec3(0.5, 0.56, 0.6);
            Hit hit = march(ray, 40.0);
            if (!hit.found) return air;
            Surface s = surface(hit.p.z < 0.02 ? vec3(0.05, 0.07, 0.03) : vec3(0.14, 0.1, 0.07), 0.9);
            vec3 c = shade(s, hit, ray, toSun, vec3(1.6)) * shadow(hit.p, toSun) + s.color * 0.4;
            return mix(c, air, fog(ray, hit.t, 0.14, 0.25));
        }`,
    }))
    s.wait(2)
})
