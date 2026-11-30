import { brace, draw, fadeIn, film, line, text } from 'vizmatic/stage'

export default film((s) => {
    s.add(line([-600, -40], [600, -40], { stroke: 'blue', width: 10 }))
    s.play(draw(brace([-600, 0], [600, 0], { depth: 60, stroke: 'yellow', width: 5 })))
    s.play(fadeIn(text('one whole turn', { size: 64, color: 'yellow' }).at(0, 130)))
    s.wait(1)
})
