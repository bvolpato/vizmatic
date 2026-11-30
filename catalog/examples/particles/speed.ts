// still: 2
import { film, halo, particles } from 'vizmatic/stage'

export default film({ background: '#02030a' }, (s) => {
    s.add(halo({ radius: 360, color: '#7fb4ff', strength: 0.8 }), particles('speed', { count: 420 }))
    s.wait(4)
})
