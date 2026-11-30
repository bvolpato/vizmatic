// still: 0.7
import { film, text, wipe } from 'vizmatic/stage'

export default film((s) => {
    s.play(wipe(text('Uncovered', { font: 'serif', size: 260, color: 'yellow' })), { duration: 1.4 })
    s.wait(0.6)
})
