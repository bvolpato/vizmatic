import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const lamp = prop3d.lamp({ glow: (t) => smoothstep(t * 2), bend: 0.2 })
    s.add(solid3d({ ...studio3d({ size: 0.52 }), eye: [-0.65, -0.77, 0.33], target: [0, 0, 0.23], lens: 1700, lights: [{ at: [-0.63, -0.73, 0.9], reach: 4.06, color: '#fff0dc', strength: 1.3, size: 0.2 }] }).add(floor3d(), lamp))
    s.wait(3)
})
