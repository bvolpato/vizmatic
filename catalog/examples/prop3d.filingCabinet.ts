import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const filingCabinet = prop3d.filingCabinet({ drawers: (t) => [0, 0.8 * smoothstep(t), 0.3 * smoothstep(t - 0.6), 0] })
    s.add(solid3d({ ...studio3d({ size: 1.45 }), eye: [1.79, -2.12, 1.49], target: [0, 0, 0.63], lens: 1700, lights: [{ at: [-1.8, -2.09, 2.55], reach: 11.61, color: '#fff0dc', strength: 1.3, size: 0.58 }] }).add(floor3d(), filingCabinet))
    s.wait(3)
})
