import { cameraPath, definePart, film, shader } from 'vizmatic/stage'
import { metalSkin, studio } from 'vizmatic/parts'

/** Five weights from one lathe. They share the form, and each place wears another metal. */
const weights = definePart({
    name: 'weights', kind: 'thing', bound: [[-0.14, -0.14, 0], [0.14, 0.14, 0.42]],
    at: [[-0.62, 0.1, 1], [-0.31, -0.02, 0.92], [0.0, 0.1, 1], [0.31, -0.02, 0.92], [0.62, 0.1, 1]].map(([x, y, scale]) => ({ at: [x!, y!, 0] as const, scale: scale! })),
    skins: {
        bronze: metalSkin({ kind: 'bronze', green: 0.55 }), brass: metalSkin({ kind: 'brass', along: 'turned' }), steel: metalSkin({ kind: 'steel', along: 'turned' }),
        lead: metalSkin({ kind: 'lead' }), iron: metalSkin({ kind: 'iron' }),
    },
    glsl: `
    float map(vec3 p) {
        float d = sdCylinder(p - vec3(0.0, 0.0, 0.115), 0.105, 0.095) - 0.02;
        d = smax(d, -sdTorus(p - vec3(0.0, 0.0, 0.17), 0.128, 0.006), 0.004);
        d = smin(d, sdCylinder(p - vec3(0.0, 0.0, 0.26), 0.038, 0.05), 0.03);
        return smin(d, sdEllipsoid(p - vec3(0.0, 0.0, 0.345), vec3(0.066, 0.066, 0.056)), 0.02);
    }
    Surface skin(vec3 p, float id, inout vec3 n) {
        if (nth == 0) return bronze(p, n);
        if (nth == 1) return brass(p, n);
        if (nth == 2) return steel(p, n);
        if (nth == 3) return lead(p, n);
        return iron(p, n);
    }`,
})

export default film({ fps: 30, bloom: 0, background: '#d9d2c8' }, (s) => {
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.4, -2.6, 0.78], target: [0.01, 0.05, 0.19], lens: 2750, aperture: 0.008, focus: [0, -0.06, 0.2] }], [6, { eye: [0.05, -2.45, 0.72], target: [0, 0.05, 0.19] }]]),
        parts: [studio(), weights],
    }))
    s.wait(6)
})
