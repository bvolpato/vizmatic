// still: 0.7
import { boundary, crossThrough, film } from 'vizmatic/stage'

export default film((s) => {
    const [calls, wall] = (['system call line', 'sandbox wall'] as const).map((label, i) => boundary({ label, width: 1300, size: 44, color: i ? 'orange' : 'teal' }).at(0, i * 320 - 160))
    s.add(calls!, wall!)
    s.play(crossThrough([calls!, wall!], calls!.x(0.5), { direction: 'round' }), { duration: 2 })
    s.wait(0.6)
})
