import { film, horizon, particles, sky } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky('night'), particles('stars', { count: 300 }), horizon({ color: '#3f6fb0' }).at(0, 420))
    s.wait(2)
})
