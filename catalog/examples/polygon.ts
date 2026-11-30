import { draw, film, polygon } from 'vizmatic/stage'

export default film((s) => {
    const roof = polygon([[-420, 40], [0, -320], [420, 40]], { stroke: 'orange', fill: 'surface', width: 6 })
    const walls = polygon([[-320, 40], [-320, 360], [320, 360], [320, 40]], { stroke: 'blue', fill: 'surface', width: 6 })
    s.play(draw(walls), draw(roof))
    s.wait(1)
})
