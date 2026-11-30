// still: 1.1
import { circle, erase, film } from 'vizmatic/stage'

export default film((s) => {
    const ring = s.add(circle(320, { stroke: 'teal', width: 10 }))
    s.wait(0.4)
    s.play(erase(ring), { duration: 1.4 })
})
