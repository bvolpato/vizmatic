import { chip, fadeIn, film, pictogram, place, row, sceneArea, text } from 'vizmatic/stage'

export default film((s) => {
    const line = row([pictogram('model', { size: 130, accent: 'teal' }), text('A model', { size: 80 }), chip('70B', { size: 56 })], { gap: 'wide' })
    s.play(fadeIn(place(line, sceneArea()).nodes, { lag: 0.2 }))
    s.wait(1)
})
