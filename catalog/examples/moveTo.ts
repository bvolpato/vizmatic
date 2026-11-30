// still: 0.6
import { circle, film, moveTo } from 'vizmatic/stage'

export default film((s) => {
    const ball = s.add(circle(90, { fill: 'teal', stroke: null }).at(-620, 160)), goal = s.add(circle(120, { stroke: 'yellow', width: 5, dash: [16, 14] }).at(620, -160))
    s.play(moveTo(ball, goal), { duration: 1.4 })
    s.wait(0.6)
})
