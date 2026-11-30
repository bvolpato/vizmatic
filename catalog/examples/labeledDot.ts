import { film, labeledDot, lagged, popIn } from 'vizmatic/stage'

export default film((s) => {
    const corners = [['A', -420, 300], ['B', 460, 240], ['C', 60, -320]] as const
    s.play(lagged(corners.map(([name, x, y]) => popIn(labeledDot(name, { size: 60, color: 'yellow' }).at(x, y))), { lag: 0.2 }))
    s.wait(1)
})
