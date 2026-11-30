import { counter, countUp, film } from 'vizmatic/stage'

export default film((s) => {
    const score = s.add(counter(0, { size: 220, suffix: '%', color: 'yellow' }))
    s.play(countUp(score, 97))
    s.wait(1)
})
