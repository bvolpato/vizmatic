import { areaUnder, axes, film } from 'vizmatic/stage'

export default film((s) => {
    const plot = s.add(axes({ x: [-3, 3], y: [0, 0.5], width: 1400, height: 720, labels: false })), bell = (x: number) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI), end = s.value(-3)
    plot.add(areaUnder(plot, bell, { from: -3, to: () => end.value, fill: 'teal', opacity: 0.4 }), plot.plot(bell, { stroke: 'teal', width: 6 }))
    s.play(end.to(1, { duration: 2 }))
    s.wait(0.8)
})
