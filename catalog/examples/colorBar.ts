import { colorBar, film, scalarField } from 'vizmatic/stage'

export default film((s) => {
    const scale = { domain: [0, 1] as const, colors: ['bg', 'blue', 'yellow'] }
    s.add(scalarField((x, y) => Math.exp(-x * x - y * y), { x: [-2, 2], y: [-2, 2], width: 760, height: 760, ...scale }).at(-220, 0))
    s.add(colorBar({ ...scale, label: 'Density', vertical: true, width: 34, height: 620, labelSize: 34 }).at(420, 0))
    s.wait(1)
})
