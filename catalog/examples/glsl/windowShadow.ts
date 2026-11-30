import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0.4, -5, 1.9], target: [0, 0, 0.6], lens: 2200 },
        glsl: `
        Window day() { return window(vec3(-2.6, 0.4, 2.0), vec3(0.4, 1.4, 0.0), vec3(0.0, 0.0, 1.5), vec3(6.4, 6.8, 7.6), vec2(3.0, 4.0), 0.12); }
        Window wall() { return window(vec3(1.5, -6.0, 2.4), vec3(4.5, 1.0, 0.0), vec3(0.0, 0.0, 2.2), vec3(0.5, 0.48, 0.44)); }
        float map(vec3 p) { vec2 q = vec2(repeat(p.xy, vec2(0.7, 9.0)).x, p.y); return min(length(q) - 0.08, p.z); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 14.0);
            if (!hit.found) return vec3(0.02, 0.018, 0.016);
            return vec3(0.55, 0.5, 0.44) * (windowLight(day(), hit.p, hit.n) * windowShadow(day(), hit.p + hit.n * 0.004) + 0.04);
        }`,
    }))
    s.wait(2)
})
