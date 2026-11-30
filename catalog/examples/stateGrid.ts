import { film, stateGrid } from 'vizmatic/stage'

export default film((s) => {
    const pages = stateGrid({ columns: 24, rows: 10, cell: 62, initial: 'absent' }).at(0, -60)
    s.add(pages.legend([['absent', 'not in memory'], ['present', 'in memory'], ['dirty', 'changed']], { size: 40 }).at(pages.left[0], 400))
    s.play(pages.enter())
    s.play(pages.change((index) => index < 168, 'present'), { duration: 1.2 })
    s.play(pages.change((index, state) => state === 'present' && index % 5 === 2, 'dirty'))
    s.wait(1)
})
