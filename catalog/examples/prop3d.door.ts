import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const door = prop3d.door({ open: (t) => 0.85 * smoothstep(t / 2), light: '#ffdca0' })
    s.add(solid3d({ ...studio3d({ size: 2.4 }), eye: [1.54, -4.21, 1.41], target: [0, 0, 1.05], lens: 1700, lights: [{ at: [-2.79, -3.24, 4.01], reach: 17.98, color: '#fff0dc', strength: 1.3, size: 0.9 }] }).add(floor3d(), door))
    s.wait(3)
})
