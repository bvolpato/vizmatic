import { fadeIn, film, lineChart } from 'vizmatic/stage'

export default film((s) => {
    const values = (base: number, swing: number) => Array.from({ length: 40 }, (_, i) => base + swing * Math.sin(i / 5) + i * swing * 0.06)
    const chart = s.add(lineChart([{ name: 'p95', values: values(120, 18), color: 'orange' }, { name: 'p50', values: values(60, 7), color: 'teal' }], { width: 1400, height: 720, labelSize: 38 }))
    s.play(fadeIn(chart))
    s.wait(1)
})
