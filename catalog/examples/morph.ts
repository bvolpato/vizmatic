// still: 0.8
import { circle, film, morph, polygon } from 'vizmatic/stage'

export default film((s) => {
    const star = polygon(Array.from({ length: 10 }, (_, i) => [(i % 2 ? 170 : 380) * Math.sin(i * Math.PI / 5), -(i % 2 ? 170 : 380) * Math.cos(i * Math.PI / 5)] as const), { stroke: 'yellow', width: 8 }), ring = s.add(circle(320, { stroke: 'teal', width: 8 }))
    s.play(morph(ring, star), { duration: 1.6 })
    s.wait(0.6)
})
