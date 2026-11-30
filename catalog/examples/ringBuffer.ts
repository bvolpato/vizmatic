import { film, ringBuffer, seq } from 'vizmatic/stage'

export default film((s) => {
    const ring = ringBuffer(8, { radius: 340, label: 'submission queue', counts: true, size: 44 })
    s.play(ring.enter())
    s.play(seq(ring.push({ label: 'read' }), ring.push({ label: 'write', color: 'orange' }), ring.push({ label: 'recv' })), { duration: 1.8 })
    s.play(ring.pop())
    s.wait(1)
})
