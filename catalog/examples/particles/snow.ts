import { film, halo, horizon, particles, sky } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky(['#0b1426', '#2a3c5c', '#56688a']), halo({ radius: 340, color: '#dfe8ff' }).at(420, -260))
    s.add(horizon({ color: '#a8bcdc' }).at(0, 380), particles('snow', { count: 420, wind: 30 }))
    s.wait(4)
})
