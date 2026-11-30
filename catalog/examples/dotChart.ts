import { dotChart, film } from 'vizmatic/stage'

export default film((s) => {
    const chart = dotChart([{ label: 'small model', value: 0.62, low: 0.56, high: 0.68 }, { label: 'large model', value: 0.81, low: 0.77, high: 0.85 }, { label: 'ensemble', value: 0.89, low: 0.87, high: 0.91 }], { domain: [0.5, 1], width: 1300, labelSize: 48, height: 420 }).at(150, 0)
    s.play(chart.enter(), { duration: 1.2 })
    s.wait(1)
})
