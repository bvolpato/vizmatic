// still: 0.6
import { film, namedBox, swap } from 'vizmatic/stage'

export default film((s) => {
    const a = s.add(namedBox('7', { width: 240, height: 240, size: 130, color: 'teal' }).at(-320, 60)), b = s.add(namedBox('3', { width: 240, height: 240, size: 130, color: 'orange' }).at(320, 60))
    s.play(swap(a, b), { duration: 1.4 })
    s.wait(0.6)
})
