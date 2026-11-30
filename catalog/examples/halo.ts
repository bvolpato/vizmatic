import { circle, film, halo } from 'vizmatic/stage'

export default film((s) => {
    s.add(halo({ radius: 520, color: 'gold' }).at(0, -60), circle(120, { fill: '#fff3d0', stroke: null }).at(0, -60), halo({ radius: 620, color: 'gold', strength: 0.4 }).at(0, 400).scale([1, 0.22]))
    s.wait(2)
})
