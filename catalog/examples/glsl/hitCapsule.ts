import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0, -8, 2.2], target: [0, 0, 1], lens: 1800 },
        glsl: `
        vec3 lit(Hit hit, Ray ray, vec3 color) { Surface s = surface(color, 0.4); vec3 sun = normalize(vec3(-0.6, -0.7, 0.8)); return shade(s, hit, ray, sun, vec3(2.0)) + around(s, hit, ray, vec3(0.2, 0.26, 0.36), vec3(0.14), vec3(0.05)); }
        vec3 light(Ray ray) {
            Hit hit = ground(ray, 0.0);
            vec3 color = vec3(0.1);
            for (int i = 0; i < 8; i++) {
                float a = float(i) * 0.785 + time * 0.3;
                Hit limb = hitCapsule(ray, vec3(0.4 * cos(a), 0.4 * sin(a), 0.3), vec3(1.7 * cos(a + 0.6), 1.7 * sin(a + 0.6), 1.9), 0.18);
                if (limb.found && (!hit.found || limb.t < hit.t)) { hit = limb; color = vec3(0.8, 0.35, 0.2); }
            }
            return hit.found ? mix(lit(hit, ray, color), vec3(0.03, 0.05, 0.09), fog(ray, hit.t, 0.02, 0.3)) : vec3(0.03, 0.05, 0.09);
        }`,
    }))
    s.wait(2)
})
