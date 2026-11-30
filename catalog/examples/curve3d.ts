import { curve3d, draw, film, gridPlane3d, scene3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.15, theta: -0.8, unit: 140 })), helix = curve3d((t) => [Math.cos(t) * 2, Math.sin(t) * 2, t / 4 - 2], 0, Math.PI * 6, { color: 'yellow', width: 6 })
    view.add(gridPlane3d({ x: [-3, 3], y: [-3, 3] }), helix)
    s.play(draw(helix, { duration: 2.4 }))
    s.wait(0.6)
})
