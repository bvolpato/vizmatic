import { dot, film, group, line, rect, to } from 'vizmatic/stage'

export default film((s) => {
    const robot = group(rect(260, 220, { radius: 30, stroke: 'teal', fill: 'surface', width: 6 }), dot(20, 'yellow').at(-55, -20), dot(20, 'yellow').at(55, -20), line([-50, 50], [50, 50], { stroke: 'teal', width: 6 })).at(-420, 0)
    s.add(robot)
    s.play(to(robot, (node) => node.moveTo([420, 0]).rotate(0.3).scale(1.5)))
    s.wait(1)
})
