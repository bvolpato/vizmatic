import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0.4, -5, 1.9], target: [0, 0, 0.6], lens: 2200 },
        glsl: `
        Window day() { return window(vec3(-2.6, 0.4, 2.0), vec3(0.4, 1.4, 0.0), vec3(0.0, 0.0, 1.5), vec3(6.4, 6.8, 7.6), vec2(3.0, 4.0), 0.12); }
        Window wall() { return window(vec3(1.5, -6.0, 2.4), vec3(4.5, 1.0, 0.0), vec3(0.0, 0.0, 2.2), vec3(0.5, 0.48, 0.44)); }
        float map(vec3 p) { return min(length(vec2(length(p.xy) - 0.8, p.z - 0.3)) - 0.28, p.z); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 14.0);
            if (!hit.found) return vec3(0.02, 0.018, 0.016);
            if (hit.p.z < 0.01) return vec3(0.03) * occlusion(hit.p, hit.n) + 0.1 * windowSeen(day(), hit.p, reflect(ray.direction, hit.n), 0.35);
            vec3 back = reflect(ray.direction, hit.n);
            return vec3(0.8, 0.83, 0.88) * (0.06 + windowSeen(day(), hit.p, back, 0.1) + 1.6 * windowSeen(wall(), hit.p, back, 0.1));
        }`,
    }))
    s.wait(2)
})
