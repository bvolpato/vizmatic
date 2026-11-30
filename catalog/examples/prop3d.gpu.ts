import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const gpu = prop3d.gpu({ fans: 2, spin: (t) => t * 6, glow: 1, light: '#8aff80' })
    s.add(solid3d({ ...studio3d({ size: 0.28 }), eye: [0.119, -0.33, 0.168], target: [0, 0, 0.06], lens: 1700, lights: [{ at: [-0.23, -0.26, 0.3], reach: 1.46, color: '#fff0dc', strength: 1.3, size: 0.073 }] }).add(floor3d(), gpu))
    s.wait(3)
})
