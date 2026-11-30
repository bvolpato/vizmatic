import { film, pipeline } from 'vizmatic/stage'

export default film((s) => {
    const flow = pipeline(['parse', 'schema', 'permission', 'execute'], { width: 1800, size: 42, gates: true, lanes: 2 })
    s.play(flow.enter())
    for (const stamp of ['parsed', 'valid', 'granted']) {
        if (stamp === 'parsed') s.play(flow.put({ id: 'call 17', badge: 'hold B7' }))
        s.play(flow.pass('call 17', stamp), { duration: 0.4 })
        s.play(flow.move('call 17'), { duration: 0.5 })
    }
    s.play(flow.put({ id: 'call 18', badge: 'hold 44', color: 'orange' }))
    s.play(flow.move('call 18'), { duration: 0.5 })
    s.play(flow.stop('call 18', 'not a text'))
    s.wait(1)
})
