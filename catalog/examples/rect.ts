import { draw, film, lagged, rect } from 'vizmatic/stage'

export default film((s) => {
    const boxes = [0, 24, 80].map((radius, i) => rect(420, 280, { radius, stroke: ['blue', 'teal', 'orange'][i]!, fill: 'surface', width: 5 }).at((i - 1) * 540, 0))
    s.play(lagged(boxes.map((box) => draw(box)), { lag: 0.3 }))
    s.wait(1)
})
