import { circle, fadeIn, film, line, rotate } from 'vizmatic/stage'

export default film((s) => {
    const hand = s.add(line([0, 0], [0, -320], { stroke: 'yellow', width: 12 })), face = s.add(circle(380, { stroke: 'dim', width: 5 }))
    s.play(rotate(hand, Math.PI * 0.6, { about: [0, 0] }), fadeIn(face), { duration: 1.4 })
    s.wait(0.6)
})
