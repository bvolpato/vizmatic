import { circle, film, horizon, rect, sky } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky(['#04050c', '#101a38', '#3a2f55']), horizon({ color: 'orange' }).at(0, 300))
    s.add(circle(130, { fill: '#ffd9a0', stroke: null, glow: 40 }).at(0, 250), rect(1920, 260, { fill: '#07080f', stroke: null }).at(0, 430))
    s.wait(2)
})
