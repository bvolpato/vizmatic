import { film, noise, numbers, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    const heights = Float32Array.from({ length: 128 * 128 }, (_, i) => noise(i % 128 / 22, Math.floor(i / 128) / 22) + 0.3 * noise(i % 128 / 9, Math.floor(i / 128) / 9))
    s.add(shader({
        camera: { eye: [0, -4, 3], target: [0, 0.4, 0.2], lens: 1900 },
        textures: { hills: numbers(heights, { size: [128, 128] }) },
        glsl: `
        float land(vec2 p) { return hills(p / 12.0 + 0.5) * 1.6 - 0.6; }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.7, 0.2, 0.5)), air = sky(ray.direction, toSun);
            Hit hit = marchLand(ray, 40.0, 160);
            if (!hit.found) return air;
            Surface s = surface(mix(vec3(0.1, 0.16, 0.06), vec3(0.5, 0.45, 0.4), smoothstep(0.2, 1.1, hit.p.z)), 0.9);
            return mix(shade(s, hit, ray, toSun, vec3(2.2, 2.0, 1.7)) * landShadow(hit.p, toSun, 10.0, 0.05) + s.color * vec3(0.12, 0.16, 0.22), air, fog(ray, hit.t, 0.03, 0.4));
        }`,
    }))
    s.wait(1)
})
