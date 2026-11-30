import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const chair = prop3d.chair({ kind: 'office', spin: (t) => 0.06 + t * 0.05 })
    s.add(solid3d({ ...studio3d({ size: 1.28 }), eye: [1.42, -2.07, 1.07], target: [0, 0, 0.56], lens: 1700, lights: [{ at: [-1.59, -1.84, 2.25], reach: 10.25, color: '#fff0dc', strength: 1.3, size: 0.51 }] }).add(floor3d(), chair))
    s.wait(3)
})
