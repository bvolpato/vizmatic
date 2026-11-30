// still: 1.05
import { film, halo, line, particles } from 'vizmatic/stage'

export default film({ background: '#06070c' }, (s) => {
    s.add(line([-960, 260], [960, 260], { stroke: 'dim', width: 4 }), halo({ radius: 260, color: '#ffc27a' }).at(0, 250))
    const sparks = particles('sparks', { count: 420, speed: 1100 }).at(0, 250)
    s.add(sparks)
    s.wait(0.6)
    s.play(sparks.fire())
    s.wait(1)
})
