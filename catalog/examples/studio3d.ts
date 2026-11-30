import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.25, background: '#05070b' }, (s) => {
    s.add(solid3d({ ...studio3d({ size: 0.35 }), eye: [0.3, -0.62, 0.3], target: [0, 0, 0.06], lens: 1700, lights: [{ at: [-0.5, -0.6, 0.5], reach: 3, color: '#fff0dc', strength: 1, size: 0.1 }] }).add(floor3d(), prop3d.gpu({ spin: (t) => t * 5, glow: 1, light: '#7fd0ff' })))
    s.wait(2)
})
