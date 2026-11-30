import { film, lanes } from 'vizmatic/stage'

export default film((s) => {
    const flow = lanes([{ name: 'client', color: 'blue' }, { name: 'server', color: 'teal' }, { name: 'database', color: 'purple' }], [
        { from: 'client', to: 'server', at: 10, label: 'request' },
        { lane: 'server', start: 10, end: 70, label: 'handles it' },
        { from: 'server', to: 'database', at: 24, label: 'query' },
        { lane: 'database', start: 24, end: 52, label: 'reads' },
        { from: 'database', to: 'server', at: 52, label: 'rows' },
        { from: 'server', to: 'client', at: 70, label: 'answer' },
    ], { width: 1400, size: 40, barHeight: 64, pitch: 210 }).at(120, 0)
    s.play(flow.enter())
    s.play(flow.advance(70), { duration: 3 })
    s.wait(1)
})
