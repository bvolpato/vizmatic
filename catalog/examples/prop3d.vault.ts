import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const vault = prop3d.vault({ open: (t) => 0.7 * smoothstep((t - 0.8) / 2), wheel: (t) => t, light: '#ffd890' })
    s.add(solid3d({ ...studio3d({ size: 2.53 }), eye: [3.07, -4.49, 1.7], target: [0, 0, 1.04], lens: 1700, lights: [{ at: [-3.4, -3.94, 4.66], reach: 21.9, color: '#fff0dc', strength: 1.3, size: 1.1 }] }).add(floor3d(), vault))
    s.wait(3)
})
