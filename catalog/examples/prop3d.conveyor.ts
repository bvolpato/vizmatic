import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const conveyor = prop3d.conveyor({ move: (t) => t * 0.4 })
    s.add(solid3d({ ...studio3d({ size: 2.64 }), eye: [1.68, -2.46, 1.3], target: [0, 0, 0.38], lens: 1700, lights: [{ at: [-1.94, -2.25, 2.44], reach: 12.49, color: '#fff0dc', strength: 1.3, size: 0.62 }] }).add(floor3d(), conveyor))
    s.wait(3)
})
