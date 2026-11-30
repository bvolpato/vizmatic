import { film, handwriting } from 'vizmatic/stage'

export default film({ look: 'paper' }, (s) => {
    const note = handwriting('Dear Sirs, it works.', { font: 'serif', size: 150, color: '#243a6b' })
    s.play(note.write({ duration: 3 }))
    s.wait(1)
})
