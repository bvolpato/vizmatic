import { dots, dynamic, film, hash, noise } from 'vizmatic/stage'

export default film((s) => {
    s.add(dynamic((time) => dots(Array.from({ length: 2400 }, (_, i) => {
        const x = hash(i) * 1900 - 950
        return [x, (noise(x / 260 + time * 0.6, i % 12) - 0.5) * 860, 0.4 + hash(i, 1)] as const
    }), { radius: 5, fill: 'teal' })))
    s.wait(2)
})
