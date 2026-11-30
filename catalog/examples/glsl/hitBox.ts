import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0, -8, 2.2], target: [0, 0, 1], lens: 1800 },
        glsl: `
        vec3 lit(Hit hit, Ray ray, vec3 color) { Surface s = surface(color, 0.4); vec3 sun = normalize(vec3(-0.6, -0.7, 0.8)); return shade(s, hit, ray, sun, vec3(2.0)) + around(s, hit, ray, vec3(0.2, 0.26, 0.36), vec3(0.14), vec3(0.05)); }
        vec3 light(Ray ray) {
            Hit hit = ground(ray, 0.0);
            vec3 color = vec3(0.1);
            for (int i = 0; i < 7; i++) {
                float x = float(i) - 3.0, high = 0.6 + 0.5 * float(i);
                Hit box = hitBox(ray, vec3(x - 0.35, -0.35, 0.0), vec3(x + 0.35, 0.35, high * 0.7));
                if (box.found && (!hit.found || box.t < hit.t)) { hit = box; color = mix(vec3(0.1, 0.35, 0.6), vec3(0.9, 0.6, 0.2), float(i) / 6.0); }
            }
            return hit.found ? mix(lit(hit, ray, color), vec3(0.03, 0.05, 0.09), fog(ray, hit.t, 0.02, 0.3)) : vec3(0.03, 0.05, 0.09);
        }`,
    }))
    s.wait(2)
})
