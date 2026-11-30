import { film, halo, particles } from 'vizmatic/stage'

export default film({ background: '#080303' }, (s) => {
    s.add(halo({ radius: 620, color: '#ff7a2a', strength: 0.8 }).at(0, 480).scale([1.6, 0.7]))
    s.add(particles('embers', { count: 500 }).at(0, 520))
    s.wait(4)
})
