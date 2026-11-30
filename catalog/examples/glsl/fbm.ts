import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        glsl: `
        vec4 paint(vec2 at) {
            vec2 p = at / 320.0;
            float cloud = fbm(p + fbm(p * 2.0 + time * 0.1, 4), 6);
            return vec4(mix(vec3(0.02, 0.06, 0.16), vec3(0.8, 0.85, 0.95), smoothstep(-0.15, 0.5, cloud)), 1.0);
        }`,
    }))
    s.wait(2)
})
