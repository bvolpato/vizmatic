import { film, rays, text } from 'vizmatic/stage'

export default film({ background: '#0b0906' }, (s) => {
    s.add(rays({ radius: 1100, color: 'gold' }), text('Found it', { font: 'serif', size: 220 }))
    s.wait(2)
})
