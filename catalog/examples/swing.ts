// still: 0.9
import { circle, dynamic, film, line, swing } from 'vizmatic/stage'

export default film((s) => {
    s.add(line([-300, -460], [300, -460], { stroke: 'dim', width: 8 }))
    s.add(dynamic((t) => {
        const angle = swing(t, 0.2, { size: 0.5 }), x = 620 * Math.sin(angle), y = -460 + 620 * Math.cos(angle)
        return [line([0, -460], [x, y], { stroke: 'ink', width: 5 }), circle(70, { fill: 'yellow', stroke: null, glow: 40 }).at(x, y)]
    }))
    s.wait(6)
})
