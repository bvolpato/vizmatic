// still: 0.6
import { film, indicate, tex } from 'vizmatic/stage'

export default film((s) => {
    const part = s.add(tex('E = m c^2', { size: 220 }))
    s.play(indicate(part.part('c^2')), { duration: 1.2 })
    s.wait(0.6)
})
