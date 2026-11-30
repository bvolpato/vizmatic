import { donut, fadeIn, film, text } from 'vizmatic/stage'

export default film((s) => {
    s.play(fadeIn(donut([{ label: 'cached', value: 72 }, { label: 'computed', value: 28 }], { radius: 330, labelSize: 42 })))
    s.play(fadeIn(text('72%', { size: 130 })))
    s.wait(1)
})
