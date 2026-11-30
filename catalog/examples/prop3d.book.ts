import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const book = prop3d.book({ open: (t) => smoothstep(t), page: (t) => Math.max(0, t - 1) * 1.2, trim: '#d8b04a' })
    s.add(solid3d({ ...studio3d({ size: 0.25 }), eye: [0.138, -0.38, 0.29], target: [0, 0, 0.018], lens: 1700, lights: [{ at: [-0.3, -0.35, 0.34], reach: 1.95, color: '#fff0dc', strength: 0.95, size: 0.098 }] }).add(floor3d(), book))
    s.wait(3)
})
