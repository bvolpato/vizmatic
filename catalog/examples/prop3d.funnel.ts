import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const funnel = prop3d.funnel({ fill: (t) => 0.8 * smoothstep(t / 2), fillColor: '#4aa3ff', color: '#cfd6dd' })
    s.add(solid3d({ ...studio3d({ size: 0.38 }), eye: [0.32, -0.75, 0.61], target: [0, 0, 0.167], lens: 1700, lights: [{ at: [-0.58, -0.67, 0.78], reach: 3.71, color: '#fff0dc', strength: 1.3, size: 0.186 }] }).add(floor3d(), funnel))
    s.wait(3)
})
