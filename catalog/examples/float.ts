import { circle, film, float, group, line } from 'vizmatic/stage'

export default film((s) => {
    const balloon = s.add(group(circle(170, { fill: 'red', stroke: null }).at(0, -120), line([0, 50], [0, 360], { stroke: 'dim', width: 5 })))
    s.play(float(balloon, { amplitude: 40, cycles: 2, duration: 4 }))
})
