import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [t * 0.2, -8, 1.5], target: [0, 0, 1.8], lens: 1400 }),
        glsl: `
        vec3 light(Ray ray) {
            Hit hit = ground(ray, 0.0);
            float far = hit.found ? hit.t : 60.0;
            vec3 c = vec3(0.004, 0.006, 0.012);
            for (int i = 0; i < 6; i++) {
                vec3 at = vec3(float(i % 2) * 4.0 - 2.0, float(i / 2) * 5.0 - 2.0, 2.6);
                if (hit.found) c += heat(2700.0) * 0.12 / (1.0 + 2.0 * dot(hit.p - at, hit.p - at));
                c += heat(2700.0) * lampAir(ray, far, at, 0.06) * 0.02;
            }
            return c;
        }`,
    }))
    s.wait(2)
})
