// still: 1.9
import { along, circle, dot, ellipse, film } from 'vizmatic/stage'

export default film((s) => {
    const sun = circle(70, { fill: 'yellow', stroke: null, glow: 30 }), path = ellipse(640, 230, { stroke: 'gridStrong', width: 3 })
    const planet = dot(26, 'blue').at(640, 0)
    s.add(path, sun, planet)
    s.play(along(planet, path, { duration: 3 }))
    s.wait(0.4)
})
