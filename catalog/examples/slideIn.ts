// still: 0.35
import { film, slideIn, text } from 'vizmatic/stage'

export default film((s) => {
    s.play(slideIn(text('from the left', { size: 150 }).at(0, -110), { from: 'left', distance: 260 }), slideIn(text('from below', { size: 150, color: 'teal' }).at(0, 110), { from: 'bottom', distance: 160 }), { duration: 1 })
    s.wait(0.6)
})
