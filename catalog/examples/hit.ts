// still: 0.62
import { circle, dynamic, film, hit } from 'vizmatic/stage'

export default film((s) => {
    s.add(dynamic((t) => {
        const blow = hit(t, 0.4, { life: 1.4 })
        return [circle(150 + 60 * blow, { fill: 'yellow', stroke: null, glow: 20 + 80 * blow, opacity: 0.2 + 0.8 * blow }), circle(220 + 360 * (1 - blow), { stroke: 'orange', width: 10 * blow + 0.01, opacity: blow })]
    }))
    s.wait(2)
})
