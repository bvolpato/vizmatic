// still: 1.2
import { circle, film, group, line, spin } from 'vizmatic/stage'

export default film((s) => {
    const wheel = s.add(group(circle(300, { stroke: 'teal', width: 10 }), ...[0, 1, 2, 3, 4, 5].map((i) => line([0, 0], [300 * Math.cos(i * Math.PI / 3), 300 * Math.sin(i * Math.PI / 3)], { stroke: 'teal', width: 8 }))))
    s.play(spin(wheel, 2, { duration: 3 }))
})
