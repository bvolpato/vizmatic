import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const robot = prop3d.robot({ mood: 'happy', arms: 0.4, eyes: '#7fe3ff' })
    s.add(solid3d({ ...studio3d({ size: 0.6 }), eye: [0.4, -1.3, 0.4], target: [0, 0, 0.2], lens: 1800, lights: [{ at: [-0.8, -1, 1.1], reach: 5, color: '#fff0dc', strength: 1.1, size: 0.3 }] }).add(floor3d({ mirror: 0.7, rough: 0.2 }), robot))
    s.wait(2)
})
