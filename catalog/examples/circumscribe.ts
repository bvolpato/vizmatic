// still: 0.9
import { circumscribe, film, text } from 'vizmatic/stage'

export default film((s) => {
    const total = s.add(text('$4,117', { size: 220 }))
    s.play(circumscribe(total, { color: 'yellow', width: 8 }), { duration: 1.6 })
    s.wait(0.4)
})
