import { circle, film, vanish } from 'vizmatic/stage'

export default film((s) => {
    const lamps = [0, 1, 2].map((i) => s.add(circle(130, { fill: ['red', 'yellow', 'green'][i]!, stroke: null }).at((i - 1) * 400, 0)))
    s.wait(0.5)
    s.play(vanish(lamps[1]!))
    s.wait(0.6)
})
