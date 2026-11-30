import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('concrete', { age: 0.5, light: { from: 'top', elevation: 0.4 } })
    const word = ground.write('LEVEL 4', { size: 300, weight: 700 })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
