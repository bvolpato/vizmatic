import { counter, countUp, film } from 'vizmatic/stage'

export default film((s) => {
    const total = s.add(counter(0, { size: 240, prefix: '+', suffix: '%', color: 'green' }))
    s.play(countUp(total, 128), { duration: 1.6 })
    s.wait(0.6)
})
