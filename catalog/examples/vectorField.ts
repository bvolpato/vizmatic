import { fadeIn, film, vectorField } from 'vizmatic/stage'

export default film((s) => {
    s.play(fadeIn(vectorField((x, y) => [-y, x + 0.4 * y])), { duration: 1 })
    s.wait(1)
})
