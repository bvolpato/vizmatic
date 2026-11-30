import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const serverRack = prop3d.serverRack({ load: 0.8, alarm: (t) => (t > 2 ? 5 : null), light: '#4fe08a' })
    s.add(solid3d({ ...studio3d({ size: 2.2 }), eye: [2.18, -3.56, 1.55], target: [0, 0, 0.96], lens: 1700, lights: [{ at: [-2.62, -3.04, 3.75], reach: 16.88, color: '#fff0dc', strength: 1.3, size: 0.84 }] }).add(floor3d(), serverRack))
    s.wait(3)
})
