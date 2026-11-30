import { decimal, film } from 'vizmatic/stage'

export default film((s) => {
    const speed = s.value(0)
    s.add(decimal(() => speed.value, { digits: 1, size: 180, suffix: ' km/h', color: 'teal' }))
    s.play(speed.to(299.8, { duration: 2 }))
    s.wait(1)
})
