import { axes, draw, fadeIn, film } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [0, 4], y: [0, 16], width: 1400, height: 780, grid: true, labelSize: 34 }))
    const curve = plot.plot((x) => x * x, { stroke: 'blue', width: 7 })
    s.play(draw(plot.lines), fadeIn(plot.numbers), draw(curve), { duration: 1.6 })
    s.play(fadeIn(plot.dotAt(3, 9, 'yellow', 16)), fadeIn(plot.guides(3, 9)))
    s.wait(1)
})
