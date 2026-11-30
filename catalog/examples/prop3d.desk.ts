import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const desk = prop3d.desk({ drawer: (t) => 0.7 * smoothstep(t / 1.6) })
    s.add(solid3d({ ...studio3d({ size: 1.54 }), eye: [1.18, -1.72, 1.04], target: [0, 0, 0.36], lens: 1700, lights: [{ at: [-1.36, -1.58, 1.8], reach: 8.77, color: '#fff0dc', strength: 1.3, size: 0.44 }] }).add(floor3d(), desk))
    s.wait(3)
})
