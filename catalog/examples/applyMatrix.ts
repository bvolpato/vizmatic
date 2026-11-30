import { applyMatrix, film, plane, rect } from 'vizmatic/stage'

export default film((s) => {
    const net = s.add(plane({ unit: 120 })), unit = s.add(rect(120, 120, { stroke: 'yellow', fill: 'surface', width: 6 }).at(60, -60))
    s.play(applyMatrix([net, unit], [[1.4, 0.6], [0.2, 1.2]]), { duration: 1.8 })
    s.wait(0.6)
})
