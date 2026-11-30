// still: 1.4
import { circle, film, orbit } from 'vizmatic/stage'

export default film((s) => {
    const sun = s.add(circle(100, { fill: 'yellow', stroke: null })), planet = s.add(circle(40, { fill: 'blue', stroke: null }).at(400, 0))
    s.add(circle(400, { stroke: 'grid', width: 4 }))
    s.play(orbit(planet, sun, { duration: 4 }))
})
