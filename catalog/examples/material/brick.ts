import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('brick', { color: '#8b5240', age: 0.4, light: { from: 'top-left', elevation: 0.5 } })
    const word = ground.write('IMPOSSIBLE', { size: 260, weight: 700 })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
