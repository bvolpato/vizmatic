import { fade, fadeIn, film, text } from 'vizmatic/stage'

export default film((s) => {
    const old = s.add(text('the old way', { font: 'serif', size: 150 }).at(0, -130)), fresh = text('the new way', { font: 'serif', size: 150, color: 'teal' }).at(0, 130)
    s.play(fade(old, 0.3), fadeIn(fresh), { duration: 1 })
    s.wait(0.6)
})
