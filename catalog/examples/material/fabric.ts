import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('fabric', { color: '#23473b', light: { from: 'top-left', elevation: 0.4 } })
    const word = ground.write('Club of 1903', { size: 220, font: 'serif', color: '#efe6cf' })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
