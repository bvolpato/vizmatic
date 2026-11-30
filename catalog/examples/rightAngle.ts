import { draw, film, polygon, rightAngle } from 'vizmatic/stage'

export default film((s) => {
    const a = [-420, 300] as const, b = [420, 300] as const, c = [-420, -320] as const
    s.play(draw(polygon([a, b, c], { stroke: 'blue', width: 7, fill: 'surface' })))
    s.play(draw(rightAngle(a, b, c, { size: 70, color: 'yellow', width: 6 })))
    s.wait(1)
})
