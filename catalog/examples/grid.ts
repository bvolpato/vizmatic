import { column, fadeIn, film, grid, pictogram, place, sceneArea, text } from 'vizmatic/stage'

export default film((s) => {
    const cells = (['database', 'model', 'chip', 'lock', 'user', 'logs'] as const).map((name) => column([pictogram(name, { size: 130, accent: 'teal' }), text(name, { size: 44 })], { gap: 'tight', align: 'center' }))
    s.play(fadeIn(place(grid(cells, { columns: 3, gap: 'loose', even: true }), sceneArea()).nodes, { lag: 0.05 }))
    s.wait(1)
})
