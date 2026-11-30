import { delay, fadeIn, film, text } from 'vizmatic/stage'

export default film((s) => {
    const first = text('first', { size: 140 }).at(0, -110), later = text('a second later', { size: 140, color: 'dim' }).at(0, 110)
    s.play(fadeIn(first), delay(fadeIn(later), 1))
    s.wait(0.6)
})
