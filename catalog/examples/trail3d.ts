import { film, integrateTrajectory, linear, point3d, scene3d, trail3d } from 'vizmatic/stage'

export default film((s) => {
    const path = integrateTrajectory((_t, [x, y, z]) => [10 * (y! - x!), x! * (28 - z!) - y!, x! * y! - 8 / 3 * z!], { initial: [1, 1, 20], to: 24, step: 0.005 })
    const view = s.add(scene3d({ phi: 1.35, theta: 0.4, unit: 190 })), t = s.value(0), at = () => { const [x, y, z] = path.sample(t.value); return [x! / 12, y! / 12, z! / 12 - 2.1] as const }
    view.add(trail3d(at, 0, 6, { tail: 6, color: 'teal', width: 4, rate: 160 }), point3d(at, { color: 'yellow', radius: 9 }))
    s.play(t.to(12, { duration: 6, ease: linear }))
})
