import { applyMatrix, arrow, film, plane } from 'vizmatic/stage'

export default film((s) => {
    const grid = s.add(plane({ unit: 120 })), x = arrow([0, 0], [120, 0], { stroke: 'green', width: 8 }), y = arrow([0, 0], [0, -120], { stroke: 'red', width: 8 })
    s.add(x, y)
    s.play(applyMatrix([grid, x, y], [[1, 1], [0, 1]]), { duration: 2 })
    s.wait(0.8)
})
