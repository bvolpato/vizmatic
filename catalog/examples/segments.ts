import { dynamic, film, noise, segments } from 'vizmatic/stage'

export default film((s) => {
    s.add(dynamic((time) => segments(Array.from({ length: 1800 }, (_, i) => {
        const x = (i % 60 - 29.5) * 32, y = (Math.floor(i / 60) - 14.5) * 34, angle = noise(x / 420 + time * 0.3, y / 420) * Math.PI * 3
        return [[x, y], [x + 26 * Math.cos(angle), y + 26 * Math.sin(angle)]] as const
    }), { stroke: 'blue', width: 3 })))
    s.wait(2)
})
