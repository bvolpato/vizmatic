import { film, scaleBy, text } from 'vizmatic/stage'

export default film((s) => {
    const word = s.add(text('louder', { font: 'serif', size: 120 }))
    s.play(scaleBy(word, 2.4), { duration: 1.2 })
    s.wait(0.6)
})
