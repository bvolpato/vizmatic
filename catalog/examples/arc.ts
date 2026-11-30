import { arc, draw, fadeIn, film, text } from 'vizmatic/stage'

export default film((s) => {
    s.add(arc(300, 0, Math.PI * 2, { stroke: 'grid', width: 34 }))
    s.play(draw(arc(300, -Math.PI / 2, Math.PI * 0.95, { stroke: 'teal', width: 34 })))
    s.play(fadeIn(text('72%', { size: 150 })))
    s.wait(1)
})
