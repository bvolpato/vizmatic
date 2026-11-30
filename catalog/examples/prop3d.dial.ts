import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const dial = prop3d.dial({ value: (t) => 0.1 + 0.6 * smoothstep(t / 2), light: '#ffb347' })
    s.add(solid3d({ ...studio3d({ size: 0.132 }), eye: [0.088, -0.24, 0.109], target: [0, 0, 0.058], lens: 1700, lights: [{ at: [-0.162, -0.188, 0.23], reach: 1.04, color: '#fff0dc', strength: 1.3, size: 0.052 }] }).add(floor3d(), dial))
    s.wait(3)
})
