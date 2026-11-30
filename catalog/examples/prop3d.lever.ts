import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const lever = prop3d.lever({ pull: (t) => smoothstep(t / 1.6), color: '#c0392b' })
    s.add(solid3d({ ...studio3d({ size: 0.72 }), eye: [1.04, -1.01, 0.67], target: [0, 0, 0.31], lens: 1700, lights: [{ at: [-0.93, -1.08, 1.3], reach: 5.99, color: '#fff0dc', strength: 1.3, size: 0.3 }] }).add(floor3d(), lever))
    s.wait(3)
})
