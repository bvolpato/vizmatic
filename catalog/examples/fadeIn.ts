// still: 1.2
import { fadeIn, film, text } from 'vizmatic/stage'

export default film((s) => {
    const words = ['measure', 'change', 'measure again'].map((word, i) => text(word, { size: 110 }).at(0, (i - 1) * 190))
    s.play(fadeIn(words, { shift: [0, 30], lag: 0.5 }), { duration: 2 })
    s.wait(0.6)
})
