import { fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const ground = material('sand', { light: { from: 'left', elevation: 0.25 } })
    const word = ground.write('S.O.S.', { size: 380, weight: 700 })
    s.add(ground)
    s.play(fadeIn(word), { duration: 0.6 })
    s.wait(2)
})
