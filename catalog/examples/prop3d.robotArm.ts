import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const robotArm = prop3d.robotArm({ reach: (t) => [0.24 * Math.cos(t), -0.34, 0.42 + 0.12 * Math.sin(t * 1.4)], open: (t) => 0.5 + 0.5 * Math.sin(t * 2), color: '#e8a13c' })
    s.add(solid3d({ ...studio3d({ size: 0.94 }), eye: [1.35, -1.31, 0.79], target: [0, 0, 0.41], lens: 1700, lights: [{ at: [-1.19, -1.39, 1.68], reach: 7.7, color: '#fff0dc', strength: 1.3, size: 0.39 }] }).add(floor3d(), robotArm))
    s.wait(3)
})
