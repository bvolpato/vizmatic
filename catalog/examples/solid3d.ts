import { film, floor3d, mesh3d, part3d, pose3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const { ball, box, lathe } = mesh3d, brass = { color: '#d09a4a', metal: 1, rough: 0.25 }
    s.add(solid3d({ ...studio3d({ size: 3 }), eye: [1.2, -5.4, 2.2], target: [0, 0, 0.6], lens: 1600, lights: [{ at: [-3, -3.6, 3.6], reach: 16, color: '#fff0dc', strength: 1.3, size: 0.8 }] }).add(
        floor3d(), part3d(ball(0.6), { color: '#c8402f', rough: 0.3 }, pose3d({ at: [-1.2, 0.3, 0.6] })),
        part3d(lathe([[0, 0], [0.6, 0], [0.5, 0.2], [0.14, 0.5], [0.12, 1], [0.5, 1.3], [0.46, 1.34], [0, 1.1]]), brass, pose3d({ at: [0.2, 0, 0] })),
        part3d(box(0.8, 0.8, 0.8, 0.06), { color: '#3d6f9e', rough: 0.5 }, pose3d({ at: [1.5, 0.4, 0.4], turn: [0, 0, 0.5] })),
    ))
    s.wait(2)
})
