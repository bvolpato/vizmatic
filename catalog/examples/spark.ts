// still: 1.5
import { along, curve, film, particles, spark } from 'vizmatic/stage'

export default film((s) => {
    const way = curve([[-840, 280], [-300, -260], [240, 160], [840, -240]]), light = spark({ size: 26 }).at(-840, 280)
    s.add(light)
    const tail = particles('sparks', { follow: light, count: 200, speed: 60, gravity: 20 })
    s.play(tail.start(), along(light, way, { duration: 2.2 }))
    s.wait(0.4)
})
