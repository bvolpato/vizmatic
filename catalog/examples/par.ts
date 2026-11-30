import { circle, draw, film, par, rect, seq, shift } from 'vizmatic/stage'

export default film((s) => {
    const a = circle(150, { stroke: 'teal', width: 8 }).at(-300, 0), b = rect(300, 300, { stroke: 'orange', width: 8 }).at(300, 0)
    s.play(seq(par(draw(a), draw(b)), par(shift(a, 0, -120), shift(b, 0, 120))), { duration: 2.4 })
    s.wait(0.6)
})
