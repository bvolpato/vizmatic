import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const theDie = prop3d.die({ face: 5, turn: 0.5, scale: 1 })
    s.add(solid3d({ ...studio3d({ size: 0.018 }), eye: [0.017, -0.054, 0.033], target: [0, 0, 0.008], lens: 1700, lights: [{ at: [-0.038, -0.044, 0.048], reach: 0.25, color: '#fff0dc', strength: 1.3, size: 0.012 }] }).add(floor3d(), theDie))
    s.wait(3)
})
