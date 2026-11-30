import { between, fadeIn, film, place, rect, text } from 'vizmatic/stage'

export default film((s) => {
    const upper = s.add(rect(1200, 200, { stroke: 'blue', fill: 'surface', radius: 24, width: 4 }).at(0, -330)), lower = s.add(rect(1200, 200, { stroke: 'orange', fill: 'surface', radius: 24, width: 4 }).at(0, 330))
    s.play(fadeIn(place(text('the room between', { size: 90 }), between(upper, lower))))
    s.wait(1)
})
