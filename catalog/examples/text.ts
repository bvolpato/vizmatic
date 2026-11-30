import { fadeIn, film, text, write } from 'vizmatic/stage'

export default film((s) => {
    const title = text('Moving pictures of ideas', { font: 'serif', size: 140 }).at(0, -80)
    const note = text('Each letter is a shape that can move.', { size: 52, color: 'dim' }).at(0, 80)
    s.play(write(title))
    s.play(fadeIn(note))
    s.wait(1)
})
