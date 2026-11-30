import { call, circle, film, indicate, seq } from 'vizmatic/stage'

export default film((s) => {
    const lamp = s.add(circle(220, { fill: 'surface', stroke: 'dim', width: 6 }))
    s.play(seq(indicate(lamp), call(() => lamp.fill('yellow'))))
    s.wait(1)
})
