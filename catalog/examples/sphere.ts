import { curve3d, film, scene3d, sphere } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.2, theta: 0.3, unit: 170 }))
    view.add(sphere(1.5, { colors: ['blue', 'teal'] }), curve3d((t) => [2.6 * Math.cos(t), 2.6 * Math.sin(t), 0], 0, Math.PI * 2, { color: 'yellow', width: 4 }))
    s.play(view.orbit({ theta: 1 }, { duration: 3 }))
})
