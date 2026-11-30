import { film, shader } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    s.add(shader({
        glsl: `
        vec4 paint(vec2 at) {
            vec3 cell = voronoi(at / 120.0);
            vec3 stone = mix(vec3(0.12, 0.11, 0.1), vec3(0.4, 0.36, 0.3), cell.z);
            return vec4(stone * smoothstep(0.02, 0.12, cell.y), 1.0);
        }`,
    }))
    s.wait(2)
})
