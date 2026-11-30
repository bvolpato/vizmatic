import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const bulb = prop3d.bulb({ glow: (t) => smoothstep(t), light: '#ffd9a0' })
    s.add(solid3d({ ...studio3d({ size: 0.122 }), eye: [0.069, -0.22, 0.082], target: [0, 0, 0.053], lens: 1700, lights: [{ at: [-0.147, -0.17, 0.21], reach: 0.95, color: '#fff0dc', strength: 1.3, size: 0.047 }] }).add(floor3d(), bulb))
    s.wait(3)
})
