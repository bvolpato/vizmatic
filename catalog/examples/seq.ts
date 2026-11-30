import { fadeIn, film, seq, text } from 'vizmatic/stage'

export default film((s) => {
    const steps = ['ready', 'steady', 'go'].map((word, i) => text(word, { size: 130, color: ['red', 'yellow', 'green'][i]! }).at((i - 1) * 520, 0))
    s.play(seq(...steps.map((word) => fadeIn(word))), { duration: 2.4 })
    s.wait(0.6)
})
