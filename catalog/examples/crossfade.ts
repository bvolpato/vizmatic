import { crossfade, film, namedBox } from 'vizmatic/stage'

export default film((s) => {
    const before = s.add(namedBox('before', { width: 700, height: 300, size: 110, color: 'orange' })), after = namedBox('after', { width: 700, height: 300, size: 110, color: 'teal' })
    s.wait(0.4)
    s.play(crossfade(before, after), { duration: 1.2 })
    s.wait(0.6)
})
