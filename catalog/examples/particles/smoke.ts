import { film, halo, particles, rect } from 'vizmatic/stage'

export default film({ background: '#0a0d14' }, (s) => {
    s.add(halo({ radius: 420, color: '#ff8a4a', strength: 0.5 }).at(0, 380))
    s.add(particles('smoke', { color: '#b8c0cc', wind: 60 }).at(0, 330), rect(150, 420, { radius: 6, fill: '#241d1c', stroke: '#3a2f2c' }).at(0, 520))
    s.wait(5)
})
