import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const flask = prop3d.flask({ kind: 'cone', fill: 0.6, color: '#3fd0a0', bubbles: 1 })
    s.add(solid3d({ ...studio3d({ size: 0.164 }), eye: [0.096, -0.31, 0.124], target: [0, 0, 0.072], lens: 1700, lights: [{ at: [-0.2, -0.24, 0.29], reach: 1.32, color: '#fff0dc', strength: 1.3, size: 0.066 }] }).add(floor3d(), flask))
    s.wait(3)
})
