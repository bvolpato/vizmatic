// still: 1.5
import { along, curve, film, polygon } from 'vizmatic/stage'

export default film((s) => {
    const route = curve([[-780, 260], [-300, -280], [260, 220], [780, -240]], { stroke: 'gridStrong', width: 5 }), plane = polygon([[40, 0], [-30, -26], [-14, 0], [-30, 26]], { fill: 'yellow', stroke: null }).scale(1.8)
    s.add(route, plane)
    s.play(along(plane, route, { orient: true }), { duration: 2.4 })
})
