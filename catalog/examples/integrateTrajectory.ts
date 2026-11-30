import { axes, colorAlong, curve, draw, film, integrateTrajectory } from 'vizmatic/stage'

export default film((s) => {
    const swing = integrateTrajectory((_t, [angle, speed]) => [speed!, -9.8 * Math.sin(angle!) - 0.12 * speed!], { initial: [2.6, 0], to: 14, step: 0.01 })
    const plot = s.add(axes({ x: [-3, 3], y: [-7, 7], width: 1200, height: 800, grid: true, labels: false, xLabel: '\\theta', yLabel: '\\omega' }))
    const path = Array.from({ length: 700 }, (_, i) => { const [angle, speed] = swing.sample(i * 0.02); return plot.world(angle!, speed!) })
    s.play(draw(curve(path, { stroke: colorAlong('yellow', 'orange', 'purple'), width: 5 })), { duration: 3 })
    s.wait(0.5)
})
