// still: 1.3
import { film, text, write } from 'vizmatic/stage'

export default film((s) => {
    s.play(write(text('Written by hand', { font: 'serif', size: 190 })), { duration: 2 })
    s.wait(0.6)
})
