import { axes, colorAlong, draw, film, group, tex, text, write } from 'vizmatic/stage'

export default film({ look: 'blueprint' }, (s) => {
    const plot = s.add(axes({ x: [-3, 3], y: [-1, 1], width: 1000, height: 520, grid: true, labels: false }).at(-360, 90))
    const wave = plot.plot((x) => Math.sin(2 * x) * Math.exp(-x * x / 4), { stroke: colorAlong('blue', 'teal', 'yellow'), width: 6 })
    s.add(text('Blueprint', { font: 'serif', size: 110, anchor: 'left' }).at(-860, -380))
    const names = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'].map((color, i) => text(color, { size: 44, color }).at(560, -240 + i * 78))
    s.play(draw(wave), write(s.add(tex('\\sin(2x)\\, e^{-x^2/4}', { size: 60 }).at(-360, 440))))
    s.add(group(...names))
    s.wait(1)
})
