import { axes3d, film, scene3d, surface } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.6, unit: 150 }))
    view.add(axes3d({ x: [-3, 3], y: [-3, 3], z: [-1, 2] }), surface((x, y) => Math.sin(x) * Math.cos(y), { x: [-3, 3], y: [-3, 3], resolution: 36, colors: ['blue', 'teal', 'yellow'] }))
    s.play(view.orbit({ theta: 0.6 }, { duration: 3 }))
    s.wait(0.4)
})
