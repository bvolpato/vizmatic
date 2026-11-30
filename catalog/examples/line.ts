import { draw, film, line } from 'vizmatic/stage'

export default film((s) => {
    const ray = line([-700, 200], [700, -200], { stroke: 'blue', width: 8 })
    const dashed = line([-700, 280], [700, -120], { stroke: 'dim', width: 4, dash: [18, 14] })
    s.play(draw(ray), draw(dashed))
    s.wait(1)
})
