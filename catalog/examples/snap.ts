// still: 0.72
import { dynamic, film, line, rect, snap } from 'vizmatic/stage'

export default film((s) => {
    s.add(line([-960, 180], [960, 180], { stroke: 'dim', width: 4 }))
    s.add(dynamic((t) => Array.from({ length: 5 }, (_, i) => rect(170, 170, { fill: 'blue', stroke: null, radius: 16 }).at((i - 2) * 300, -520 + 615 * snap(t, 0.2 + i * 0.16, { over: 0.16 })))))
    s.wait(2)
})
