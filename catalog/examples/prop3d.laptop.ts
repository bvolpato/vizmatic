import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const laptop = prop3d.laptop({ open: (t) => smoothstep(t / 1.4), screen: 'code' })
    s.add(solid3d({ ...studio3d({ size: 0.34 }), eye: [0.28, -0.52, 0.32], target: [0, 0, 0.101], lens: 1700, lights: [{ at: [-0.39, -0.46, 0.52], reach: 2.54, color: '#fff0dc', strength: 1.3, size: 0.127 }] }).add(floor3d(), laptop))
    s.wait(3)
})
