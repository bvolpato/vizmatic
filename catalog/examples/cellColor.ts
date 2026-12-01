// still: 1
import { cellColor, film, group, heatmap, rect, seededRandom, text } from 'vizmatic/stage'

export default film((s) => {
    const random = seededRandom(4), rows = Array.from({ length: 8 }, () => Array.from({ length: 16 }, () => Math.max(-1, Math.min(1, (random() + random() + random() - 1.5) * 1.1))))
    s.add(heatmap(rows, { cell: 72, gap: 8, colors: cellColor.ramp(), domain: [-1, 1], radius: 10 }).at(0, -110))
    const values = [-1, -0.6, -0.2, 0, 0.2, 0.6, 1]
    s.add(group(...values.flatMap((v, i) => [rect(110, 70, { radius: 12, fill: cellColor(v), stroke: null }).at((i - 3) * 150, 330), text(String(v), { size: 44 }).at((i - 3) * 150, 415)])))
    s.wait(2)
})
