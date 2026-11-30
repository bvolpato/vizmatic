import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const paperStack = prop3d.paperStack({ height: (t) => 0.02 + 0.05 * smoothstep(t / 2) })
    s.add(solid3d({ ...studio3d({ size: 0.34 }), eye: [0.23, -0.42, 0.25], target: [0, 0, 0.022], lens: 1700, lights: [{ at: [-0.33, -0.39, 0.38], reach: 2.15, color: '#fff0dc', strength: 0.85, size: 0.107 }] }).add(floor3d(), paperStack))
    s.wait(3)
})
