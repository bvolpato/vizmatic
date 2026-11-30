import { appear, circle, film, stagger } from 'vizmatic/stage'

export default film((s) => {
    const lamps = [0, 1, 2].map((i) => circle(130, { fill: ['red', 'yellow', 'green'][i]!, stroke: null }).at((i - 1) * 400, 0))
    s.play(stagger(lamps, (lamp) => appear(lamp), { lag: 0.5 }), { duration: 1.5 })
    s.wait(0.6)
})
