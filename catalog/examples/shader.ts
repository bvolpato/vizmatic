import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: (t) => ({ eye: [t * 0.3, -9, 1.6], target: [0, 0, 1.5], lens: 1500 }),
        uniforms: { sun: [-0.5, 0.8, 0.12], warm: '#ffb27a' },
        glsl: `
        vec3 light(Ray ray) {
            vec3 toSun = normalize(sun), air = sky(ray.direction, toSun);
            Hit hit = ground(ray, 0.0);
            if (!hit.found) return air;
            vec3 n = waves(hit.p.xy * 0.7, time, 0.5, footprint(hit.t) * 0.7);
            vec3 back = reflect(ray.direction, n);
            vec3 sea = mix(vec3(0.004, 0.02, 0.04), sky(vec3(back.xy, abs(back.z)), toSun), fresnel(dot(n, -ray.direction), 0.03));
            return mix(sea, air, fog(ray, hit.t, 0.012, 0.3));
        }`,
    }))
    s.wait(2)
})
