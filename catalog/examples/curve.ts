import { colorAlong, curve, dot, draw, fadeIn, film } from 'vizmatic/stage'

export default film((s) => {
    const points = [[-760, 160], [-420, -220], [-60, 120], [300, -180], [740, 60]] as const
    s.play(draw(curve(points, { stroke: colorAlong('blue', 'teal', 'yellow'), width: 8 })), { duration: 1.6 })
    s.play(fadeIn(points.map(([x, y]) => dot(13, 'ink').at(x, y))))
    s.wait(1)
})
