// still: 1.7
import { dipPen, film, handwriting } from 'vizmatic/stage'

export default film({ look: 'paper' }, (s) => {
    const note = handwriting('It works.', { font: 'serif', size: 220, color: '#243a6b' })
    const pen = note.hold(dipPen({ length: 520 }))
    s.add(pen)
    s.play(note.write({ duration: 3 }))
    s.wait(0.6)
})
