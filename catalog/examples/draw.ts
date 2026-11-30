// still: 0.9
import { circle, draw, film, regularPolygon } from 'vizmatic/stage'

export default film((s) => {
    s.play(draw(regularPolygon(6, 320, { stroke: 'teal', fill: 'surface', width: 8 })), draw(circle(200, { stroke: 'yellow', width: 6 })), { duration: 1.6 })
    s.wait(0.6)
})
