import { arrow, circle, draw, film } from 'vizmatic/stage'

export default film((s) => {
    const a = circle(90, { stroke: 'teal', width: 5 }).at(-520, 0), b = circle(90, { stroke: 'orange', width: 5 }).at(520, 0)
    s.add(a, b)
    s.play(draw(arrow([-420, 0], [420, 0], { stroke: 'ink', width: 6 })), draw(arrow([420, 60], [-420, 60], { stroke: 'yellow', width: 5, bend: -200 })))
    s.wait(1)
})
