import { callout, circle, fadeIn, film } from 'vizmatic/stage'

export default film((s) => {
    const part = s.add(circle(130, { stroke: 'teal', fill: 'surface', width: 6 }).at(-260, 0))
    s.play(fadeIn(callout(part, 'This part stores the state', { size: 56, side: 'right', distance: 160 })))
    s.wait(1)
})
