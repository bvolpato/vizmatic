import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const robot = prop3d.robot({ mood: 'happy', head: (t) => 0.3 * Math.sin(t), arms: (t) => [0.2, 0.6 + 0.2 * Math.sin(t * 5)], eyes: '#7fe3ff' })
    s.add(solid3d({ ...studio3d({ size: 0.59 }), eye: [0.34, -1.09, 0.4], target: [0, 0, 0.26], lens: 1700, lights: [{ at: [-0.71, -0.82, 1.01], reach: 4.58, color: '#fff0dc', strength: 1.3, size: 0.23 }] }).add(floor3d(), robot))
    s.wait(3)
})
