// still: 1.2
import { cameraPath, film, floor3d, hit, mesh3d, part3d, pose3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const path = cameraPath([[0, { eye: [-1.6, -6.4, 2.4], target: [0, 0, 0.7], lens: 1700 }], [1.6, { eye: [0.4, -2.6, 1.1], target: [0, 0, 0.8] }], [3, { eye: [2.2, -3.2, 1.8], target: [0, 0, 0.7], roll: 0.04 }]], { shake: (t) => hit(t, 1.8, { size: 0.006 }) })
    const gold = { color: '#d09a4a', metal: 1, rough: 0.25 }
    s.add(solid3d({ ...studio3d({ size: 2.4 }), camera: path, lights: [{ at: [-2.6, -3, 3.4], reach: 14, color: '#fff0dc', strength: 1.3, size: 0.7 }] }).add(
        floor3d(), part3d(mesh3d.ball(0.6), gold, pose3d({ at: [0, 0, 0.6] })), part3d(mesh3d.box(0.6, 0.6, 0.6, 0.05), { color: '#3d6f9e', rough: 0.5 }, pose3d({ at: [1.3, 0.5, 0.3], turn: [0, 0, 0.4] })),
    ))
    s.wait(3.4)
})
