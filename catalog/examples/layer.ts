import { circle, film, halo, layer, sky, text } from 'vizmatic/stage'

export default film((s) => {
    const far = layer(halo({ radius: 420, color: '#ffb27a' }).at(300, 120), ...[0, 1, 2, 3, 4].map((i) => circle(90, { fill: ['orange', 'yellow', 'teal', 'pink', 'blue'][i]!, stroke: null, opacity: 0.7 }).at(i * 330 - 660, 120 - 60 * (i % 2)))).blur(26)
    s.add(sky('dusk'), far, text('rack focus', { font: 'serif', size: 190, color: 'white' }))
    s.wait(2)
})
