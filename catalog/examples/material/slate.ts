import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('slate', { age: 0.4 })
    const word = ground.write('E = mc²', { size: 320, font: 'serif' })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
