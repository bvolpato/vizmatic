import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const monitor = prop3d.monitor({ screen: 'chart' })
    s.add(solid3d({ ...studio3d({ size: 0.67 }), eye: [0.42, -1, 0.4], target: [0, 0, 0.23], lens: 1700, lights: [{ at: [-0.68, -0.79, 0.96], reach: 4.41, color: '#fff0dc', strength: 1.3, size: 0.22 }] }).add(floor3d(), monitor))
    s.wait(3)
})
