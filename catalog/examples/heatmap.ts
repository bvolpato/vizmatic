import { film, heatmap } from 'vizmatic/stage'

export default film((s) => {
    const weights = Array.from({ length: 5 }, (_, row) => Array.from({ length: 8 }, (_, col) => Math.sin(row * 1.3 + col * 0.7)))
    const grid = heatmap(weights, { size: 40, values: true, axes: ['layer', 'head'], domain: [-1, 1], colors: ['orange', 'surface', 'blue'] })
    s.play(grid.enter(), { duration: 1.2 })
    s.play(grid.light({ row: 2 }))
    s.wait(1)
})
