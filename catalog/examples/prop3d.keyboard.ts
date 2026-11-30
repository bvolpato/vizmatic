import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const keyboard = prop3d.keyboard({ accent: '#ff8f5a', press: (key, t) => Math.max(0, Math.sin(t * 5 + key * 2.4) - 0.8) * 5 })
    s.add(solid3d({ ...studio3d({ size: 0.33 }), eye: [0.129, -0.27, 0.22], target: [0, 0, 0.012], lens: 1700, lights: [{ at: [-0.23, -0.26, 0.25], reach: 1.46, color: '#fff0dc', strength: 1.3, size: 0.073 }] }).add(floor3d(), keyboard))
    s.wait(3)
})
