import { draw, film, surroundingBox, tex } from 'vizmatic/stage'

export default film((s) => {
    const formula = s.add(tex('F = m a', { size: 190 }))
    s.play(draw(surroundingBox(formula, { color: 'yellow', width: 6 })))
    s.wait(1)
})
