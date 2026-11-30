import { draw, film, svgPath } from 'vizmatic/stage'

export default film((s) => {
    const heart = svgPath('M0 90C-110 10 -90 -70 -40 -70C-15 -70 0 -50 0 -35C0 -50 15 -70 40 -70C90 -70 110 10 0 90Z', { stroke: 'red', fill: 'surface', width: 2 }).scale(3.6)
    s.play(draw(heart))
    s.wait(1)
})
