// still: 0.35
import { film, flash, text } from 'vizmatic/stage'

export default film((s) => {
    s.add(text('click', { size: 120, color: 'dim' }).at(0, 360))
    s.play(flash([0, 0], { radius: 220, color: 'yellow' }), { duration: 0.8 })
    s.wait(0.4)
})
