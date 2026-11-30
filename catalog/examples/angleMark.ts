import { angleMark, draw, fadeIn, film, line, tex } from 'vizmatic/stage'

export default film((s) => {
    const o = [-500, 260] as const, a = [560, 260] as const, b = [380, -300] as const
    s.add(line(o, a, { stroke: 'ink', width: 6 }), line(o, b, { stroke: 'ink', width: 6 }))
    s.play(draw(angleMark(o, a, b, { radius: 190, color: 'yellow', width: 6 })))
    s.play(fadeIn(tex('\\theta', { size: 100, color: 'yellow' }).at(-210, 170)))
    s.wait(1)
})
