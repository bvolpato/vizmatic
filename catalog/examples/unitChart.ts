import { film, unitChart } from 'vizmatic/stage'

export default film((s) => {
    const people = unitChart([{ count: 262, label: '262 the same' }, { count: 39, color: 'green', label: '39 better' }, { count: 14, color: 'red', label: '14 worse' }], { rows: 11, labelSize: 46, cell: 30 })
    s.play(people.enter(), { duration: 1.6 })
    s.wait(1)
})
