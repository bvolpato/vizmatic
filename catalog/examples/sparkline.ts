import { draw, film, sparkline, text } from 'vizmatic/stage'

export default film((s) => {
    const trend = Array.from({ length: 60 }, (_, i) => Math.sin(i / 6) + 0.5 * Math.sin(i / 2.3) + i * 0.03)
    s.add(text('requests', { size: 80, color: 'dim' }).at(-560, 0), text('1,284', { size: 110 }).at(560, 0))
    s.play(draw(sparkline(trend, { width: 620, height: 170, color: 'teal', weight: 7 })))
    s.wait(1)
})
