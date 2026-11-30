import { film, horizon, particles, sky } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky('night'), particles('stars', { count: 500, seed: 4 }), horizon({ color: '#4a6ea8' }).at(0, 430))
    s.wait(4)
})
