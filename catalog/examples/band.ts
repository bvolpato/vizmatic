import { axes, band, film } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [0, 30], y: [0, 40], width: 1500, height: 760, grid: true, labelSize: 34 })), mid = (x: number) => 14 + 0.5 * x + 4 * Math.sin(x / 2), now = s.value(18)
    plot.add(plot.plot((x) => mid(x), { stroke: 'ink', width: 5, to: () => Math.min(18, now.value) }))
    plot.add(band(plot, (x) => mid(x) - 0.5 * Math.max(0, x - 18), (x) => mid(x) + 0.5 * Math.max(0, x - 18), { from: 18, to: () => now.value, fill: 'blue', opacity: 0.35 }), plot.plot(mid, { from: 18, to: () => now.value, stroke: 'blue', width: 5 }))
    s.play(now.to(30, { duration: 2 }))
    s.wait(0.8)
})
