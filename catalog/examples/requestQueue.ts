import { film, requestQueue } from 'vizmatic/stage'

export default film((s) => {
    const queue = requestQueue([{ id: 'A', work: 2, color: 'blue' }, { id: 'B', work: 4, color: 'teal' }, { id: 'C', work: 6, color: 'purple' }, { id: 'D', work: 4, color: 'orange' }, { id: 'E', work: 2, color: 'green' }], { width: 1800, slots: 3, size: 50, names: { slots: 'GPU batch' } })
    s.play(queue.enter())
    s.play(queue.admit(queue.next(3)), { duration: 1.6 })
    s.play(queue.arrive([{ id: 'F', work: 3, color: 'red' }]))
    s.play(queue.run(1))
    s.wait(1)
})
