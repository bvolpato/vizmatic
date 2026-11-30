import { film, gridPlane3d, scene3d, sphere } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ eye: [4, -9, 4], target: [0, 0, 0.5] }))
    view.add(gridPlane3d({ x: [-6, 6], y: [-6, 6] }), sphere(1.2, { colors: ['orange', 'yellow'] }))
    s.wait(2)
})
