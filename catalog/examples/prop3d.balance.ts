import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const balance = prop3d.balance({ lean: (t) => 0.8 * Math.sin(t) })
    s.add(solid3d({ ...studio3d({ size: 0.58 }), eye: [0.31, -1, 0.35], target: [0, 0, 0.23], lens: 1700, lights: [{ at: [-0.65, -0.76, 0.92], reach: 4.22, color: '#fff0dc', strength: 1.3, size: 0.21 }] }).add(floor3d(), balance))
    s.wait(3)
})
