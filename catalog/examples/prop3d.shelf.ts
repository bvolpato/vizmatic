import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const shelf = prop3d.shelf({ full: 0.85, seed: 3 })
    s.add(solid3d({ ...studio3d({ size: 2.13 }), eye: [1.91, -3.5, 1.33], target: [0, 0, 0.93], lens: 1700, lights: [{ at: [-2.49, -2.89, 3.58], reach: 16.05, color: '#fff0dc', strength: 1.3, size: 0.8 }] }).add(floor3d(), shelf))
    s.wait(3)
})
