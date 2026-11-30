import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0, -6.5, 2.6], target: [0, 0, 0.9], lens: 1800 },
        glsl: `
        float map(vec3 p) {
            float d = sdSphere(p - vec3(0.0, 0.0, 1.1), 0.7);
            for (int i = 0; i < 5; i++) { float a = float(i) * 1.256 + time; d = smin(d, sdSphere(p - vec3(cos(a), sin(a), 1.1 + 0.4 * sin(a * 2.0)), 0.3), 0.35); }
            return min(d, p.z);
        }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.6, -0.6, 0.9));
            Hit hit = march(ray, 40.0);
            if (!hit.found) return vec3(0.04, 0.06, 0.1);
            Surface s = surface(hit.p.z < 0.06 ? vec3(0.08) : vec3(0.75, 0.25, 0.15), 0.35);
            return shade(s, hit, ray, toSun, vec3(2.0)) * shadow(hit.p, toSun) + s.color * 0.25 * occlusion(hit.p, hit.n);
        }`,
    }))
    s.wait(2)
})
