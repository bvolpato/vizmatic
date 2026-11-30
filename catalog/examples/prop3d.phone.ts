import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const phone = prop3d.phone({ screen: 'chat' })
    s.add(solid3d({ ...studio3d({ size: 0.162 }), eye: [0.105, -0.29, 0.12], target: [0, 0, 0.071], lens: 1700, lights: [{ at: [-0.192, -0.22, 0.27], reach: 1.24, color: '#fff0dc', strength: 1.3, size: 0.062 }] }).add(floor3d(), phone))
    s.wait(3)
})
