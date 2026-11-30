import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [t * 0.2, -8, 1.5], target: [0, 0, 1.8], lens: 1400 }),
        glsl: `
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.3, 1.0, 0.04 + time * 0.02));
            return sky(ray.direction, toSun);
        }`,
    }))
    s.wait(2)
})
