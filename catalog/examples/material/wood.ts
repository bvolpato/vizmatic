import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('wood', { color: '#8a5a34', light: { from: 'top-right', elevation: 0.5 } })
    const word = ground.write('No. 7 Mill Lane', { size: 190, font: 'serif', color: '#f0e2c4' })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
