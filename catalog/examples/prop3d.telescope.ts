import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const telescope = prop3d.telescope({ up: 0.5, around: (t) => 0.4 + 0.2 * Math.sin(t) })
    s.add(solid3d({ ...studio3d({ size: 1.57 }), eye: [2.11, -2.27, 1.12], target: [0, 0, 0.69], lens: 1700, lights: [{ at: [-1.94, -2.25, 2.75], reach: 12.52, color: '#fff0dc', strength: 1.3, size: 0.63 }] }).add(floor3d(), telescope))
    s.wait(3)
})
