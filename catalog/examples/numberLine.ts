import { film, numberLine } from 'vizmatic/stage'

export default film((s) => {
    const ruler = numberLine({ range: [0, 1], step: 0.25, length: 1500, size: 44, points: [{ name: 'A', value: 0.31, color: 'teal' }, { name: 'B', value: 0.78, color: 'orange' }], thresholds: [{ at: 0.5, label: 'cutoff' }], bands: ['reject', 'accept'], counts: true })
    s.play(ruler.enter(), { duration: 1.4 })
    s.play(ruler.move('A', 0.62), { duration: 1 })
    s.wait(1)
})
