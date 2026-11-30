import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0.4, -5, 1.9], target: [0, 0, 0.6], lens: 2200 },
        glsl: `
        Window day() { return window(vec3(-2.6, 0.4, 2.0), vec3(0.4, 1.4, 0.0), vec3(0.0, 0.0, 1.5), vec3(6.4, 6.8, 7.6), vec2(3.0, 4.0), 0.12); }
        Window wall() { return window(vec3(1.5, -6.0, 2.4), vec3(4.5, 1.0, 0.0), vec3(0.0, 0.0, 2.2), vec3(0.5, 0.48, 0.44)); }
        float map(vec3 p) { return min(min(sdSphere(p - vec3(-1.1, 0.0, 0.6), 0.6), sdSphere(p - vec3(0.3, 0.0, 0.6), 0.6)), min(sdSphere(p - vec3(1.7, 0.0, 0.6), 0.6), p.z)); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 14.0);
            if (!hit.found) return vec3(0.02, 0.018, 0.016);
            bool floor_ = hit.p.z < 0.01;
            Surface s = surface(floor_ ? vec3(0.2) : vec3(0.7, 0.2, 0.12), floor_ ? 0.6 : hit.p.x < -0.4 ? 0.9 : hit.p.x < 1.0 ? 0.4 : 0.12);
            return windowShade(s, hit, ray, day()) * windowShadow(day(), hit.p + hit.n * 0.004) + (windowShade(s, hit, ray, wall()) + s.color * 0.04) * occlusion(hit.p, hit.n);
        }`,
    }))
    s.wait(2)
})
