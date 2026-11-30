import { axes, contourPaths, draw, film, lagged, polyline, ramp } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [-2, 2], y: [-1.5, 1.5], width: 1200, height: 860, labels: false }))
    const levels = contourPaths((x, y) => (x * x - 1) ** 2 + 1.4 * y * y + 0.3 * x, { x: [-2, 2], y: [-1.5, 1.5], levels: [0, 0.2, 0.5, 0.9, 1.4, 2, 2.8] })
    const rings = levels.flatMap(({ paths }, i) => paths.map((points) => polyline(points.map(([x, y]) => plot.world(x, y)), { stroke: ramp(7, 'blue', 'teal', 'yellow')[i]!, width: 4 })))
    s.play(lagged(rings.map((one) => draw(one)), { lag: 0.12 }), { duration: 2 })
    s.wait(0.6)
})
