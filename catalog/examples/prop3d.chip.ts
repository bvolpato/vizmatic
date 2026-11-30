import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const chip = prop3d.chip({ work: (t) => smoothstep(t), light: '#5fd0ff' })
    s.add(solid3d({ ...studio3d({ size: 0.066 }), eye: [0.034, -0.08, 0.055], target: [0, 0, 0.002], lens: 1700, lights: [{ at: [-0.063, -0.073, 0.069], reach: 0.41, color: '#fff0dc', strength: 1.3, size: 0.02 }] }).add(floor3d(), chip))
    s.wait(3)
})
