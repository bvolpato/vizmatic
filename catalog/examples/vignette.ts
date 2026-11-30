import { film, sky, text, vignette } from 'vizmatic/stage'

export default film((s) => {
    s.add(sky('day'), text('quiet corners', { font: 'serif', size: 200, color: '#16304a' }), vignette())
    s.wait(2)
})
