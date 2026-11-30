import { film, hash, points3d, scene3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.15, theta: -0.4, unit: 150 }))
    for (const [k, color] of (['blue', 'orange', 'green'] as const).entries()) view.add(points3d(Array.from({ length: 260 }, (_, i) => [2.4 * Math.cos(k * 2.1) + hash(i, k) * 1.4 - 0.7, 2.4 * Math.sin(k * 2.1) + hash(i, k + 5) * 1.4 - 0.7, hash(i, k + 9) * 2 - 1] as const), { color, radius: 5 }))
    s.play(view.orbit({ theta: 0.6 }, { duration: 3 }))
})
