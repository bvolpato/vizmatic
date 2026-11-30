import { film, tokens } from 'vizmatic/stage'

export default film((s) => {
    const strip = tokens(['The', ' quick', ' brown', ' fox', ' jump', 's'], { size: 60, rows: { id: [464, 2068, 7586, 21831, 4391, 82] }, spans: [{ from: 4, to: 5, label: 'one word' }] })
    s.play(strip.enter(), { duration: 1.2 })
    s.play(strip.mark(3, 'masked'))
    s.wait(1)
})
