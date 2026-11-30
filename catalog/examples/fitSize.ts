import { film, fitSize, rect, text } from 'vizmatic/stage'

export default film((s) => {
    const names = ['Ada', 'a much longer name', 'the longest name of all of them']
    names.forEach((name, i) => {
        const size = fitSize(name, 620, 64, { font: 'sans' })
        s.add(rect(680, 150, { radius: 18, stroke: 'blue', fill: 'surface', width: 3 }).at(0, (i - 1) * 220), text(name, { size }).at(0, (i - 1) * 220))
    })
    s.wait(1)
})
