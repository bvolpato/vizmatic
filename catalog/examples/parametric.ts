import { colorAlong, draw, film, parametric } from 'vizmatic/stage'

export default film((s) => {
    const knot = parametric((t) => [520 * Math.sin(3 * t), 380 * Math.sin(4 * t + 0.4)], 0, 2 * Math.PI, { stroke: colorAlong('purple', 'blue', 'teal'), width: 6, samples: 400 })
    s.play(draw(knot), { duration: 3 })
    s.wait(0.6)
})
