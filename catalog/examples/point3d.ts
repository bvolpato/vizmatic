import { axes3d, film, point3d, scene3d, trail3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.6, unit: 150 })), t = s.value(0), at = () => [2 * Math.cos(t.value), 2 * Math.sin(t.value), t.value / 4 - 1] as const
    view.add(axes3d({ x: [-3, 3], y: [-3, 3], z: [-2, 2] }), trail3d(at, 0, 3, { color: 'teal' }), point3d(at, { color: 'yellow', radius: 11 }))
    s.play(t.to(8, { duration: 3 }))
})
