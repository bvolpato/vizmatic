import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        camera: { eye: [0, -8, 1.8], target: [0, 0, 1.4], lens: 1700 },
        glsl: `
        vec3 light(Ray ray) {
            Hit hit = ground(ray, 0.0);
            vec3 c = hit.found ? vec3(0.02) + heat(2200.0) * 0.12 * exp(-dot(hit.p.xy, hit.p.xy) * 0.5) : vec3(0.004);
            return c + sparks(ray, hit.found ? hit.t : 60.0, vec3(0.0, 0.0, 0.1), 160, 4.5, 1.4);
        }`,
    }))
    s.wait(2)
})
