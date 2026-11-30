import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [-1, -5, 1.8], target: [0, 0, 0.8], lens: 2000 },
        glsl: `
        float map(vec3 p) { return min(sdSphere(p - vec3(0.0, 0.0, 0.9), 0.9) - 0.16 * tile(p * 1.4).x - 0.03 * tile(p * 6.0).y, p.z - 0.08 * tile(vec3(p.xy * 0.6, 0.0)).x); }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.7, -0.5, 0.6)), air = vec3(0.16, 0.2, 0.28);
            Hit hit = march(ray, 40.0);
            if (!hit.found) return air;
            float wide = footprint(hit.t);
            Surface s = surface(vec3(0.34, 0.29, 0.24) * (1.0 + 1.5 * tile(hit.p * 3.0, wide * 3.0).x), 0.9);
            vec3 c = shade(s, hit, ray, toSun, vec3(2.4, 2.1, 1.7)) * shadow(hit.p, toSun) + s.color * vec3(0.16, 0.2, 0.28) * occlusion(hit.p, hit.n);
            return mix(c, air, fog(ray, hit.t, 0.03, 0.3));
        }`,
    }))
    s.wait(2)
})
