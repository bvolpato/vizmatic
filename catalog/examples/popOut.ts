// still: 0.75
import { film, namedBox, popOut } from 'vizmatic/stage'

export default film((s) => {
    const box = s.add(namedBox('temporary', { width: 620, height: 260, size: 84, color: 'orange' }))
    s.wait(0.4)
    s.play(popOut(box), { duration: 0.8 })
})
