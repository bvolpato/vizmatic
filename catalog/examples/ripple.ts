// still: 1
import { dot, film, lagged, ripple } from 'vizmatic/stage'

export default film((s) => {
    s.add(dot(26, 'teal'))
    s.play(lagged([ripple([0, 0], { radius: 380 }), ripple([0, 0], { radius: 380 }), ripple([0, 0], { radius: 380 })], { lag: 0.3 }), { duration: 1.8 })
})
