import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const gauge = prop3d.gauge({ value: (t) => 0.15 + 0.7 * smoothstep(t / 2) })
    s.add(solid3d({ ...studio3d({ size: 0.24 }), eye: [0.139, -0.45, 0.172], target: [0, 0, 0.106], lens: 1700, lights: [{ at: [-0.29, -0.34, 0.42], reach: 1.9, color: '#fff0dc', strength: 1.3, size: 0.095 }] }).add(floor3d(), gauge))
    s.wait(3)
})
