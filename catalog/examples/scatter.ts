import { film, scatter } from 'vizmatic/stage'

export default film((s) => {
    const fruit = [[1, 2], [1.6, 3.1], [2.3, 2.2], [2.8, 3.4]] as const, tools = [[6.4, 6.2], [7.2, 7.5], [8.1, 6.4], [7.7, 5.4]] as const
    const chart = scatter([...fruit.map(([x, y]) => ({ x, y, group: 'fruit' })), ...tools.map(([x, y]) => ({ x, y, group: 'tools' })), { x: 3.6, y: 4.2, name: 'q', query: true }], { x: [0, 10], y: [0, 10], width: 860, height: 860, radius: 13, nameSize: 40, labelSize: 30 })
    s.play(chart.enter(), { duration: 1.2 })
    s.play(chart.nearest('q', 3))
    s.wait(1)
})
