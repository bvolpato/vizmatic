import { boundary, film } from 'vizmatic/stage'

export default film((s) => {
    const calls = boundary({ label: 'system call line', above: 'user space', below: 'kernel', tally: ['system call', 'system calls'], width: 1400, size: 46, tallySide: 'over' })
    s.play(calls.enter())
    s.play(calls.cross(calls.x(0.4), { direction: 'round', label: 'read()' }), { duration: 1.4 })
    s.play(calls.addCrossings(400), { duration: 1.2 })
    s.wait(1)
})
