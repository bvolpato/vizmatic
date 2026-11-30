import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0, -4, 0.7], target: [0, 2, 0.2], lens: 1500 },
        glsl: `
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.5, 0.6, 0.35)), air = vec3(0.4, 0.46, 0.55);
            Hit hit = ground(ray, 0.0);
            if (!hit.found) return air;
            float wide = footprint(hit.t);
            vec4 grain = tile(hit.p * 8.0, wide * 8.0);
            hit.n = normalize(vec3(0.5 * vec2(grain.y, grain.w) * fine(hit.t, 0.06), 1.0));
            Surface s = surface(vec3(0.3, 0.24, 0.18) * (1.0 + grain.x), 0.8);
            return mix(shade(s, hit, ray, toSun, vec3(2.4, 2.0, 1.6)) + s.color * 0.3, air, fog(ray, hit.t, 0.04, 0.3));
        }`,
    }))
    s.wait(2)
})
