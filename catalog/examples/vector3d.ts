import { axes3d, film, scene3d, vector3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.7, unit: 150 }))
    view.add(axes3d({ x: [-3, 3], y: [-3, 3], z: [0, 2.6] }), vector3d([0, 0, 0], [2.4, 0, 0], { color: 'red' }), vector3d([0, 0, 0], [0, 2.4, 0], { color: 'green' }), vector3d([0, 0, 0], [0, 0, 2.4], { color: 'blue' }))
    s.play(view.orbit({ theta: 0.1 }, { duration: 2 }))
})
