import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [t * 0.2, -8, 1.5], target: [0, 0, 4.2], lens: 1400 }),
        glsl: `
        vec3 light(Ray ray) {
            vec3 toMoon = normalize(vec3(0.3, 1.0, 0.62));
            vec3 c = sky(ray.direction, vec3(0.0, 0.6, -0.5)) * 0.4 + stars(ray.direction, 1.0) + moon(ray.direction, toMoon, 0.04);
            float land = 0.06 + 0.05 * fbm(vec2(atan(ray.direction.x, ray.direction.y) * 6.0, 0.0), 5);
            return ray.direction.z < land ? vec3(0.002, 0.003, 0.006) : c;
        }`,
    }))
    s.wait(2)
})
