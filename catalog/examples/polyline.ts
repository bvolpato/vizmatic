import { draw, film, hash, polyline } from 'vizmatic/stage'

export default film((s) => {
    const points = Array.from({ length: 25 }, (_, i) => [i * 66 - 792, 220 - i * 14 - 90 * hash(i)] as const)
    s.play(draw(polyline(points, { stroke: 'teal', width: 6 })), { duration: 1.6 })
    s.wait(1)
})
