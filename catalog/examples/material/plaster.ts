import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('plaster', { color: '#c9b79a', light: { from: 'left', elevation: 0.3 } })
    const word = ground.write('Trattoria', { size: 260, font: 'serif', color: '#7a2f24' })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
