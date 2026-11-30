import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const lock = prop3d.lock({ key: (t) => 0.25 * smoothstep(t), open: (t) => smoothstep(t - 1) })
    s.add(solid3d({ ...studio3d({ size: 0.098 }), eye: [0.114, -0.21, 0.091], target: [0, 0, 0.043], lens: 1700, lights: [{ at: [-0.151, -0.175, 0.2], reach: 0.97, color: '#fff0dc', strength: 1.3, size: 0.049 }] }).add(floor3d(), lock))
    s.wait(3)
})
