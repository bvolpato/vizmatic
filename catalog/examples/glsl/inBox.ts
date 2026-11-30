import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0, -8, 2.2], target: [0, 0, 1], lens: 1800 },
        glsl: `
        vec3 light(Ray ray) {
            vec3 c = mix(vec3(0.03, 0.05, 0.09), vec3(0.01), step(0.0, ray.direction.z));
            float t0, t1, thick = 0.0;
            if (!inBox(ray, vec3(-2.2, -1.0, 0.1), vec3(2.2, 1.0, 2.1), t0, t1)) return c;
            for (int i = 0; i < 40; i++) {
                vec3 p = ray.origin + ray.direction * mix(t0, t1, (float(i) + random(0)) / 40.0);
                vec3 edge = smoothstep(vec3(0.0), vec3(0.5), vec3(2.2, 1.0, 1.0) - abs(p - vec3(0.0, 0.0, 1.1)));
                thick += max(tile(p * 0.9 + vec3(0.0, 0.0, -time * 0.2)).x + 0.12, 0.0) * edge.x * edge.y * edge.z * (t1 - t0) / 40.0;
            }
            return mix(vec3(0.75, 0.82, 0.95), c, exp(-4.0 * thick));
        }`,
    }))
    s.wait(2)
})
