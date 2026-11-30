// still: 1
import { dot, film, overshoot, retime, shift, smoother } from 'vizmatic/stage'

export default film((s) => {
    const slow = s.add(dot(60, 'teal').at(-700, -120)), fast = s.add(dot(60, 'orange').at(-700, 120))
    s.play(retime(shift(slow, 1400, 0), { duration: 2.4, ease: smoother }), retime(shift(fast, 1400, 0), { duration: 1.2, ease: overshoot(1.4) }))
    s.wait(0.4)
})
