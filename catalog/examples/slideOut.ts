// still: 0.7
import { film, slideOut, text } from 'vizmatic/stage'

export default film((s) => {
    const word = s.add(text('up and away', { size: 180 }))
    s.wait(0.4)
    s.play(slideOut(word, { to: 'top', distance: 260 }), { duration: 0.8 })
})
