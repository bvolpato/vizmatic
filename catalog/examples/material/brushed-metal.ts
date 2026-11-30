import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('brushed-metal', { color: '#b9bec4' })
    const word = ground.write('SERIAL 0042', { size: 220, weight: 700 })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
