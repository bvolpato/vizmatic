import { attentionMatrix, fadeIn, film } from 'vizmatic/stage'

export default film((s) => {
    const words = ['the', 'cat', 'sat', 'down'], scores = [[1], [0.3, 0.7], [0.2, 0.5, 0.3], [0.1, 0.2, 0.4, 0.3]]
    const grid = attentionMatrix(words, words, scores.map((row) => [...row, 0, 0, 0].slice(0, 4)), { size: 44, values: true, mask: 'causal', axes: ['queries', 'keys'] })
    s.play(fadeIn(grid))
    s.play(grid.light({ row: 2 }))
    s.wait(1)
})
