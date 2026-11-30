import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0, -6, 2.6], target: [0, 0, 0.6], lens: 2000 },
        glsl: `
        vec3 lit(Hit hit, Ray ray, vec3 color) { Surface s = surface(color, 0.4); vec3 sun = normalize(vec3(-0.6, -0.7, 0.8)); return shade(s, hit, ray, sun, vec3(2.0)) + around(s, hit, ray, vec3(0.2, 0.26, 0.36), vec3(0.14), vec3(0.05)); }
        vec2 map(vec3 p) { return nearer(vec2(p.z, 1.0), nearer(vec2(sdTorus(p - vec3(0.0, 0.0, 0.5), 1.1, 0.3), 2.0), vec2(sdSphere(p - vec3(0.0, 0.0, 0.8), 0.6), 3.0))); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 40.0);
            if (!hit.found) return vec3(0.03, 0.05, 0.09);
            vec3 color = hit.id < 1.5 ? vec3(0.1) : hit.id < 2.5 ? vec3(0.2, 0.5, 0.7) : vec3(0.85, 0.55, 0.2);
            return mix(lit(hit, ray, color) * occlusion(hit.p, hit.n), vec3(0.03, 0.05, 0.09), fog(ray, hit.t, 0.02, 0.3));
        }`,
    }))
    s.wait(2)
})
