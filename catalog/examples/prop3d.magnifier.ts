import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const magnifier = prop3d.magnifier({ turn: -0.7 })
    s.add(solid3d({ ...studio3d({ size: 0.25 }), eye: [0.072, -0.23, 0.22], target: [0, 0, 0.012], lens: 1700, lights: [{ at: [-0.196, -0.23, 0.22], reach: 1.27, color: '#fff0dc', strength: 1.3, size: 0.063 }] }).add(floor3d(), magnifier))
    s.wait(3)
})
