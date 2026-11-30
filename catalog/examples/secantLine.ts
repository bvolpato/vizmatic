// still: 1.2
import { axes, film, secantLine } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [-1, 5], y: [-1, 9], width: 1400, height: 800, labelSize: 34 })), f = (x: number) => 0.4 * x * x, step = s.value(3)
    plot.add(plot.plot(f, { stroke: 'blue', width: 6 }), secantLine(plot, f, 1, () => 1 + step.value))
    s.play(step.to(0.4, { duration: 2.4 }))
    s.wait(0.6)
})
