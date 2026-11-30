import { column, fadeIn, film, place, row, sceneArea, text } from 'vizmatic/stage'

export default film((s) => {
    const list = column(['measure first', 'change one thing', 'measure again'].map((line, i) => row([text(String(i + 1), { size: 60, color: 'teal' }), text(line, { size: 72 })], { gap: 'normal' })), { gap: 'wide' })
    s.play(fadeIn(place(list, sceneArea()).nodes, { lag: 0.1 }))
    s.wait(1)
})
