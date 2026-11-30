import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('leather', { color: '#5a2f1e', light: { from: 'top-left', elevation: 0.5 } })
    const word = ground.write('Memoirs', { size: 300, font: 'serif', color: '#d6a84a' })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
