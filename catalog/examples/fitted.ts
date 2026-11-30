import { fadeIn, film, fitted, place, sceneArea, steps } from 'vizmatic/stage'

export default film((s) => {
    const area = sceneArea()
    s.play(fadeIn(place(fitted(area, (width) => steps(['measure', 'compare', 'decide'], { width, size: 56, current: 1 })), area)))
    s.wait(1)
})
