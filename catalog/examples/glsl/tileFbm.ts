import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        glsl: `
        vec4 paint(vec2 at) {
            vec3 p = vec3(at / 420.0, time * 0.05);
            float smoke = tileFbm(p + 0.6 * tileFbm(p * 1.7, 5), 9);
            return vec4(mix(vec3(0.01, 0.02, 0.05), vec3(0.75, 0.5, 0.32), smoothstep(-0.2, 0.55, smoke)), 1.0);
        }`,
    }))
    s.wait(2)
})
