import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        glsl: `
        vec4 paint(vec2 at) {
            float n = noise(vec3(at / 150.0, time * 0.4));
            return vec4(mix(vec3(0.02, 0.1, 0.2), vec3(0.3, 0.9, 0.8), 0.5 + 0.5 * n), 1.0);
        }`,
    }))
    s.wait(2)
})
