import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0.4, -5, 1.9], target: [0, 0, 0.6], lens: 2200 },
        glsl: `
        Window day() { return window(vec3(-2.6, 0.4, 2.0), vec3(0.4, 1.4, 0.0), vec3(0.0, 0.0, 1.5), vec3(6.4, 6.8, 7.6), vec2(3.0, 4.0), 0.12); }
        Window wall() { return window(vec3(1.5, -6.0, 2.4), vec3(4.5, 1.0, 0.0), vec3(0.0, 0.0, 2.2), vec3(0.5, 0.48, 0.44)); }
        vec2 map(vec3 p) { return nearer(vec2(p.z, 1.0), vec2(smin(sdCylinder(p - vec3(0.0, 0.0, 0.25), 0.62, 0.22) - 0.03, sdSphere(p - vec3(0.0, 0.0, 0.85), 0.36), 0.2), 2.0)); }
        vec3 light(Ray ray) {
            Hit hit = march(ray, 14.0);
            if (!hit.found) return vec3(0.02, 0.018, 0.016);
            float seen = windowShadow(day(), hit.p + hit.n * 0.004), open = occlusion(hit.p, hit.n);
            if (hit.id < 1.5) return windowShade(surface(vec3(0.24, 0.13, 0.06), 0.5), hit, ray, day()) * seen + vec3(0.02, 0.012, 0.006) * open;
            vec3 back = reflect(ray.direction, hit.n);
            return vec3(1.0, 0.7, 0.32) * (0.06 + windowSeen(day(), hit.p, back, 0.16) + 1.6 * windowSeen(wall(), hit.p, back, 0.16)) * open;
        }`,
    }))
    s.wait(2)
})
