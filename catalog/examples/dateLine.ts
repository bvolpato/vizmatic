import { dateLine, film } from 'vizmatic/stage'

export default film((s) => {
    const record = dateLine([{ at: 2017, label: 'the paper' }, { at: 2020, label: 'the large model', color: 'teal' }, { at: '2022-11-30', label: 'the chat', color: 'orange' }, { at: '2025-06-10', label: 'the agents', note: 'run for hours', color: 'purple' }], { width: 1700, from: 2016, to: 2027, size: 46 })
    s.play(record.enter())
    s.play(record.showAll(), { duration: 2 })
    s.wait(1)
})
