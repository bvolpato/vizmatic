import { braceLabel, fadeIn, film, matrix } from 'vizmatic/stage'

export default film((s) => {
    const m = s.add(matrix([[2, 1], [0, 3]], { size: 150 }).at(0, -80))
    s.play(fadeIn(braceLabel(m, '\\text{a linear map}', { side: 'bottom', size: 72 })))
    s.wait(1)
})
