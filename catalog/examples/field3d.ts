import { field3d, film, floor3d, pose3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const drop = field3d({ distance: 'smin(smin(sdSphere(p, 0.55), sdSphere(p - vec3(0.62, 0.0, 0.25), 0.34), 0.35), sdSphere(p - vec3(-0.5, -0.2, 0.5), 0.28), 0.3)', material: { color: '#d8a24a', metal: 1, rough: 0.18 }, bound: 1.2 }, (t) => pose3d({ at: [0, 0, 0.9], turn: [0, 0, t] }))
    s.add(solid3d({ ...studio3d({ size: 2.4 }), eye: [1.4, -4, 2], target: [0, 0, 0.8], lens: 1700, lights: [{ at: [-2.4, -2.8, 3], reach: 12, color: '#fff0dc', strength: 1.2, size: 0.6 }] }).add(floor3d(), drop))
    s.wait(2)
})
