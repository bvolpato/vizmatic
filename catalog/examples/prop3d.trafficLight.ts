// still: 0.5
import { film, floor3d, prop3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const trafficLight = prop3d.trafficLight({ pole: false, show: (t) => (t < 1 ? 'red' : t < 1.6 ? 'yellow' : 'green') })
    s.add(solid3d({ ...studio3d({ size: 3.35 }), eye: [0.76, -2.46, 0.71], target: [0, 0, 0.5], lens: 1700, lights: [{ at: [-1.6, -1.86, 2.21], reach: 10.34, color: '#fff0dc', strength: 1.3, size: 0.52 }] }).add(floor3d(), trafficLight))
    s.wait(3)
})
