// still: 1.1
import { dynamic, film, line, rect, settle } from 'vizmatic/stage'

export default film((s) => {
    s.add(line([-960, 260], [960, 260], { stroke: 'dim', width: 4 }))
    s.add(dynamic((t) => Array.from({ length: 5 }, (_, i) => rect(200, 200, { fill: 'teal', stroke: null, radius: 16 }).at((i - 2) * 300, -420 + 580 * settle(t, 0.2 + i * 0.3)))))
    s.wait(3)
})
