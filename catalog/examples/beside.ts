import { beside, film, namedBox, text } from 'vizmatic/stage'

export default film((s) => {
    const box = s.add(namedBox('the cache', { width: 520, height: 220, size: 72, color: 'teal' }))
    for (const side of ['left', 'right', 'above', 'under'] as const) s.add(beside(text(side, { size: 60, color: 'yellow' }), box, side, 'wide'))
    s.wait(1)
})
