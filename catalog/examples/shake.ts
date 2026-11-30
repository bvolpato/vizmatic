// still: 0.25
import { film, pictogram, shake } from 'vizmatic/stage'

export default film((s) => {
    const lock = s.add(pictogram('lock', { size: 420, accent: 'red' }))
    s.play(shake(lock), { duration: 0.8 })
    s.wait(0.6)
})
