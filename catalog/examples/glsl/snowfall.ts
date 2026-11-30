import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [t * 0.2, -8, 1.5], target: [0, 0, 1.8], lens: 1400 }),
        glsl: `
        vec3 light(Ray ray) {
            vec3 air = mix(vec3(0.16, 0.2, 0.3), vec3(0.03, 0.05, 0.1), smoothstep(-0.1, 0.5, ray.direction.z));
            Hit hit = ground(ray, 0.0);
            vec3 c = hit.found ? mix(vec3(0.3, 0.34, 0.42), air, fog(ray, hit.t, 0.06, 0.3)) : air;
            return c + snowfall(ray, hit.found ? hit.t : 60.0, 1.0);
        }`,
    }))
    s.wait(2)
})
