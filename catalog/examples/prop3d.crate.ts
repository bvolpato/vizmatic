import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const crate = prop3d.crate({ open: (t) => 0.6 * smoothstep(t / 1.6) })
    s.add(solid3d({ ...studio3d({ size: 0.66 }), eye: [1.42, -2.07, 1.2], target: [0, 0, 0.42], lens: 1700, lights: [{ at: [-1.63, -1.89, 2.16], reach: 10.52, color: '#fff0dc', strength: 1.3, size: 0.53 }] }).add(floor3d(), crate))
    s.wait(3)
})
