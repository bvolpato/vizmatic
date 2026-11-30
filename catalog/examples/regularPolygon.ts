import { draw, film, lagged, regularPolygon } from 'vizmatic/stage'

export default film((s) => {
    const signs = [3, 4, 5, 6, 8].map((sides, i) => regularPolygon(sides, 140, { stroke: ['red', 'orange', 'yellow', 'teal', 'blue'][i]!, width: 6 }).at((i - 2) * 350, 0))
    s.play(lagged(signs.map((sign) => draw(sign)), { lag: 0.2 }))
    s.wait(1)
})
