import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const gear = prop3d.gear({ teeth: 18, spin: (t) => t * 0.12, material: 'brass' })
    s.add(solid3d({ ...studio3d({ size: 0.44 }), eye: [0.41, -0.76, 0.3], target: [0, 0, 0.192], lens: 1700, lights: [{ at: [-0.54, -0.63, 0.77], reach: 3.49, color: '#fff0dc', strength: 1.3, size: 0.174 }] }).add(floor3d(), gear))
    s.wait(3)
})
