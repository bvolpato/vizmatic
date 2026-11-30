import { film, group, picture, rect, shader, text } from 'vizmatic/stage'

export default film({ bloom: 0 }, (s) => {
    const page = group(rect(800, 500, { fill: '#f4efe2', stroke: null }), text('FOR SALE', { font: 'serif', size: 150, color: '#8a2a22' }))
    s.add(shader({
        camera: { eye: [-2.2, -5, 1.4], target: [0, 0, 1.1], lens: 1900, aperture: 0.03 },
        textures: { board: picture(page, { width: 2.4 }) },
        glsl: `
        float map(vec3 p) { return min(sdBox(p - vec3(0.0, 0.0, 1.2), vec3(1.25, 0.04, 0.8)), min(sdCylinder(p - vec3(0.0, 0.05, 0.4), 0.05, 0.6), p.z)); }
        vec3 light(Ray ray) {
            vec3 toSun = normalize(vec3(-0.6, -0.7, 0.8)), air = sky(ray.direction, toSun);
            Hit hit = march(ray, 60.0);
            if (!hit.found) return air;
            vec4 paper = board(hit.p.xz - vec2(0.0, 1.2));
            Surface s = surface(hit.p.z < 0.01 ? vec3(0.1, 0.14, 0.05) : hit.n.y < -0.9 && hit.p.z > 0.4 ? mix(vec3(0.3, 0.2, 0.12), paper.rgb, paper.a) : vec3(0.3, 0.2, 0.12), 0.9);
            return mix(shade(s, hit, ray, toSun, vec3(2.0)) * shadow(hit.p, toSun) + s.color * 0.25, air, fog(ray, hit.t, 0.02, 0.5));
        }`,
    }))
    s.wait(1)
})
