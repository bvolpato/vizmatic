import { eventLog, film } from 'vizmatic/stage'

export default film((s) => {
    const log = eventLog([{ id: 1, name: 'Started', detail: 'order 4117' }, { id: 2, name: 'ChargeScheduled', detail: 'card' }], { title: 'event history', footer: (count) => `${count} events`, visible: 5, size: 48, width: 1500 })
    s.play(log.enter())
    s.play(log.append([{ id: 3, name: 'ChargeCompleted', detail: 'ch_1002', state: 'new' }, { id: 4, name: 'ReserveScheduled', detail: 'stock', state: 'waiting' }]), { duration: 1.6 })
    s.play(log.focus(4))
    s.wait(1)
})
