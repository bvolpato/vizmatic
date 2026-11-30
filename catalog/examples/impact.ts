// still: 0.95
import { film, impact, line, moveTo, sky, spark, vanish } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky('night'), line([-960, 300], [960, 300], { stroke: 'dim', width: 4 }))
    const rock = spark({ size: 22 }).at(700, -500)
    s.play(moveTo(rock, [0, 290]), { duration: 0.7 })
    s.play(vanish(rock), impact([0, 290]), { duration: 1.2 })
    s.wait(0.4)
})
