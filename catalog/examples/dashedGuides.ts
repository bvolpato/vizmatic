import { axes, dashedGuides, fadeIn, film } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [0, 4], y: [0, 16], width: 1400, height: 780, labelSize: 34 }))
    plot.add(plot.plot((x) => x * x, { stroke: 'blue', width: 6 }))
    const guides = dashedGuides(plot, 3, 9)
    plot.add(guides)
    s.play(fadeIn(guides), fadeIn(plot.dotAt(3, 9, 'yellow', 16)))
    s.wait(1)
})
