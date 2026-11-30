// still: 0.6
import { film, shockwave, spark } from 'vizmatic/stage'

export default film((s) => {
    s.add(spark({ size: 18 }))
    s.play(shockwave([0, 0], { radius: 620 }), { duration: 1.4 })
    s.wait(0.4)
})
