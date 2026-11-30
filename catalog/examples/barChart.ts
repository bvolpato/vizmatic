import { barChart, film } from 'vizmatic/stage'

export default film((s) => {
    const chart = barChart([{ label: 'sat', value: 0.46 }, { label: 'slept', value: 0.27 }, { label: 'ran', value: 0.15 }, { label: 'ate', value: 0.08 }, { label: 'flew', value: 0.04 }], { width: 1400, height: 620, max: 0.6, labelSize: 46, states: true, format: (v) => v.toFixed(2) })
    s.play(chart.enter(), { duration: 1.2 })
    s.play(chart.mark('sat', 'chosen'))
    s.wait(1)
})
