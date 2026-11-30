import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const key = prop3d.key({ material: 'gold', turn: [Math.PI / 2, 0, 0], at: [0, 0, 0.03] })
    s.add(solid3d({ ...studio3d({ size: 0.149 }), eye: [0.059, -0.191, 0.071], target: [0, 0, 0.03], lens: 1700, lights: [{ at: [-0.127, -0.147, 0.165], reach: 0.82, color: '#fff0dc', strength: 1.3, size: 0.041 }] }).add(floor3d(), key))
    s.wait(3)
})
