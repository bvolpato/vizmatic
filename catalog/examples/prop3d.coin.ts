// still: 0.36
import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const coin = prop3d.coin({ material: 'gold', flip: (t) => 1.5 * smoothstep(t / 2) , height: (t) => 0.03 * Math.sin(Math.PI * Math.min(1, t / 2)) })
    s.add(solid3d({ ...studio3d({ size: 0.033 }), eye: [0.027, -0.088, 0.047], target: [0, 0, 0.018], lens: 1700, lights: [{ at: [-0.06, -0.07, 0.082], reach: 0.39, color: '#fff0dc', strength: 1.3, size: 0.019 }] }).add(floor3d(), coin))
    s.wait(3)
})
