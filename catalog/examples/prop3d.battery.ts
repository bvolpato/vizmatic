import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const battery = prop3d.battery({ charge: (t) => 0.15 + 0.6 * smoothstep(t / 2.4) })
    s.add(solid3d({ ...studio3d({ size: 0.24 }), eye: [0.177, -0.42, 0.195], target: [0, 0, 0.103], lens: 1700, lights: [{ at: [-0.29, -0.33, 0.41], reach: 1.86, color: '#fff0dc', strength: 1.3, size: 0.093 }] }).add(floor3d(), battery))
    s.wait(3)
})
