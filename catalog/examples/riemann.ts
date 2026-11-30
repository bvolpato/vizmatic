import { axes, film, morph, riemann } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [0, 4], y: [0, 16], width: 1400, height: 780, labelSize: 34 })), f = (x: number) => x * x
    let bars = riemann(plot, f, { from: 0, to: 4, n: 6 })
    plot.add(bars, plot.plot(f, { stroke: 'yellow', width: 6 }))
    for (const n of [12, 32]) {
        const next = riemann(plot, f, { from: 0, to: 4, n })
        plot.add(next)
        s.play(morph(bars, next))
        bars = next
    }
    s.wait(0.6)
})
