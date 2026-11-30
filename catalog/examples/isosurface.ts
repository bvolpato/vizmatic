import { film, isosurface, scene3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.5, unit: 210 }))
    view.add(isosurface((x, y, z) => Math.exp(-((x - 0.8) ** 2 + y * y + z * z)) + Math.exp(-((x + 0.8) ** 2 + y * y + z * z)), { x: [-2.4, 2.4], y: [-2, 2], z: [-2, 2], level: 0.42, resolution: 26, normals: 'decreasing', color: 'teal' }))
    s.play(view.orbit({ theta: 0.5 }, { duration: 3 }))
})
