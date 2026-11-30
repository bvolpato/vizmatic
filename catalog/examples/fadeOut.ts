// still: 1.3
import { fadeOut, film, text } from 'vizmatic/stage'

export default film((s) => {
    const words = ['one', 'two', 'three'].map((word, i) => s.add(text(word, { size: 130 }).at((i - 1) * 480, 0)))
    s.wait(0.4)
    s.play(fadeOut(words, { shift: [0, -40], lag: 0.5 }), { duration: 1.6 })
})
