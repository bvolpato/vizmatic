import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [t * 0.2, -8, 1.5], target: [0, 0, 1.8], lens: 1400 }),
        glsl: `
        vec3 light(Ray ray) {
            vec3 toMoon = normalize(vec3(0.1, 1.0, 0.22)), night = vec3(0.006, 0.012, 0.03) + vec3(0.02, 0.03, 0.06) * exp(-8.0 * abs(ray.direction.z));
            Hit hit = ground(ray, 0.0);
            if (!hit.found) return night + moon(ray.direction, toMoon, 0.05) * 1.5;
            vec3 n = waves(hit.p.xy * 0.5, time, 0.9, footprint(hit.t) * 0.5), back = reflect(ray.direction, n);
            return vec3(0.002, 0.006, 0.012) + fresnel(dot(n, -ray.direction), 0.03) * vec3(0.05, 0.08, 0.13) + vec3(0.9, 0.95, 1.0) * pow(max(dot(back, toMoon), 0.0), 220.0) * 3.0;
        }`,
    }))
    s.wait(2)
})
