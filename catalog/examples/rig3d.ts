import { film, floor3d, mesh3d, part3d, pose3d, rig3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const steel = { color: '#b8c0ca', metal: 1, rough: 0.3 }, arm = part3d(mesh3d.box(0.16, 1.2, 0.12, 0.03), steel, pose3d({ at: [0, 0.5, 0] })), bob = part3d(mesh3d.ball(0.24), { color: '#c8402f', rough: 0.3 }, pose3d({ at: [0, 1.1, 0] })), stand = part3d(mesh3d.lathe([[0.5, 0], [0.12, 0.12], [0.09, 1.2], [0, 1.22]]), steel)
    const swing = rig3d([arm, bob], (t) => pose3d({ at: [0, 0, 1.26], turn: [0, 0, t * 2.4] }), { shutter: 1 / 50 })
    s.add(solid3d({ ...studio3d({ size: 3 }), eye: [0.6, -4.6, 2.6], target: [0, 0, 0.8], lens: 1600, lights: [{ at: [-2.6, -3, 3.4], reach: 14, color: '#fff0dc', strength: 1.3, size: 0.7 }] }).add(floor3d(), stand, swing))
    s.wait(3)
})
