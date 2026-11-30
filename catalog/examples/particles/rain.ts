import { film, halo, particles, sky } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky(['#05080d', '#101a24', '#1d2c36']), halo({ radius: 460, color: '#ffb56b', strength: 0.7 }).at(-420, -120))
    s.add(particles('rain', { count: 500, wind: -160 }))
    s.wait(4)
})
