// still: 2.1
import { along, curve, film, particles, sky, spark } from 'vizmatic/stage'

export default film((s) => {
    const light = spark({ size: 16 }).at(-860, 260), embers = particles('embers', { follow: light, count: 420, life: 1.8, speed: 80, spread: 6.28, gravity: 80 })
    s.add(sky('night'), particles('stars'))
    s.play(embers.start(), along(light, curve([[-860, 260], [-420, -220], [60, -260], [620, 60]]), { duration: 2.4 }))
    s.wait(0.6)
})
