// still: 1.6
import { film, text, typewriter } from 'vizmatic/stage'

export default film((s) => {
    s.play(typewriter(text('The answer is on the next page.', { font: 'mono', size: 80 })), { duration: 2.4 })
    s.wait(0.6)
})
