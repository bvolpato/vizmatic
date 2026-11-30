// still: 1
import { dot, film, lagged, popIn } from 'vizmatic/stage'

export default film((s) => {
    const dots = Array.from({ length: 12 }, (_, i) => dot(34, 'teal').at((i - 5.5) * 140, 60 * Math.sin(i / 1.6)))
    s.play(lagged(dots.map((one) => popIn(one)), { lag: 0.15 }), { duration: 2 })
    s.wait(0.6)
})
