import { draw, film, lagged, pictogram } from 'vizmatic/stage'

export default film((s) => {
    const names = ['database', 'model', 'chip', 'lock', 'user', 'workflow', 'graph', 'logs'] as const
    const pictures = names.map((name, i) => pictogram(name, { size: 210, accent: 'teal' }).at((i % 4 - 1.5) * 400, i < 4 ? -170 : 210))
    s.play(lagged(pictures.map((one) => draw(one)), { lag: 0.12 }), { duration: 2 })
    s.wait(1)
})
