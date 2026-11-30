import { axes3d, film, gridPlane3d, scene3d, vector3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.7, unit: 150 }))
    view.add(gridPlane3d({ x: [-3, 3], y: [-3, 3] }), axes3d({ x: [-3, 3], y: [-3, 3], z: [0, 3] }), vector3d([0, 0, 0], [2, 1.4, 2.2], { color: 'yellow' }))
    s.play(view.orbit({ theta: 0.2 }, { duration: 2 }))
})
