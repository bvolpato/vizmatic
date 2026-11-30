// still: 2.6
import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const envelope = prop3d.envelope({ open: (t) => smoothstep(t), letter: (t) => 0.5 * smoothstep(t - 1), seal: '#a3262a' })
    s.add(solid3d({ ...studio3d({ size: 0.24 }), eye: [0.151, -0.49, 0.147], target: [0, 0, 0.075], lens: 1700, lights: [{ at: [-0.32, -0.37, 0.42], reach: 2.07, color: '#fff0dc', strength: 0.8, size: 0.103 }] }).add(floor3d(), envelope))
    s.wait(3)
})
