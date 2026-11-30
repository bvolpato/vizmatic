import { axes, film, tangentLine } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [-1, 5], y: [-2, 5], width: 1400, height: 800, labelSize: 34 })), f = (x: number) => 0.2 * x ** 3 - x * x + x + 2, at = s.value(0)
    plot.add(plot.plot(f, { stroke: 'blue', width: 6 }), tangentLine(plot, f, () => at.value))
    s.play(at.to(4, { duration: 2.6 }))
    s.wait(0.6)
})
