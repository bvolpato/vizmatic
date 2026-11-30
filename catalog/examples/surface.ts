import { film, scene3d, surface } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.05, theta: -0.5, unit: 165 }))
    view.add(surface((x, y, t) => 0.7 * Math.sin(Math.hypot(x, y) * 2.4 - t * 2), { x: [-3, 3], y: [-3, 3], resolution: 44, colors: ['purple', 'blue', 'teal'] }))
    s.wait(3)
})
