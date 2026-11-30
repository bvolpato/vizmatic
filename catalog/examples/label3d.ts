import { film, gridPlane3d, label3d, point3d, scene3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.6, unit: 180 }))
    view.add(gridPlane3d({ x: [-2, 2], y: [-2, 2] }), point3d(() => [1.2, -0.6, 1.4], { color: 'yellow', radius: 12 }), label3d('\\text{the optimum}', [1.2, -0.6, 1.95], { size: 54, color: 'yellow' }))
    s.play(view.orbit({ theta: 0.1 }, { duration: 2 }))
})
