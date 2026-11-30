import { circle, draw, film } from 'vizmatic/stage'

export default film((s) => {
    s.play(draw(circle(300, { stroke: 'teal', fill: 'surface', width: 8 })), draw(circle(190, { stroke: 'yellow', width: 5, dash: [20, 16] })))
    s.wait(1)
})
