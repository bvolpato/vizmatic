// still: 0.8
import { curve, film, pulse } from 'vizmatic/stage'

export default film((s) => {
    const wire = s.add(curve([[-780, 160], [-260, -200], [260, 200], [780, -160]], { stroke: 'gridStrong', width: 7 }))
    s.play(pulse(wire, { color: 'yellow', length: 0.25, width: 10 }), { duration: 1.6 })
})
