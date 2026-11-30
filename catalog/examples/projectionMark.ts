import { arrow, draw, film, projectionMark } from 'vizmatic/stage'

export default film((s) => {
    const o = [-600, 260] as const, u = [640, 40] as const, p = [140, -320] as const
    s.add(arrow(o, u, { stroke: 'teal', width: 7 }), arrow(o, p, { stroke: 'orange', width: 7 }))
    s.play(draw(projectionMark(p, o, u, { color: 'yellow', width: 5 })))
    s.wait(1)
})
