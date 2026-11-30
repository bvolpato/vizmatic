import { circle, dynamic, film, polygon, tileAt } from 'vizmatic/stage'

export default film((s) => {
    const ground = (x: number, t: number) => 300 * tileAt([x / 420, t * 0.3, 0.4])[0]
    for (const [k, fill] of ['#16324a', '#1d5a68', '#2f8a7a'].entries()) s.add(dynamic((t) => polygon([[-960, 560], ...Array.from({ length: 97 }, (_, i) => [i * 20 - 960, k * 130 - 60 - ground(i * 20 - 960 + k * 700, t)] as const), [960, 560]], { fill, stroke: null })))
    s.add(dynamic((t) => circle(46, { fill: 'orange', stroke: null }).at(0, 200 - 46 - ground(1400, t))))
    s.wait(2)
})
