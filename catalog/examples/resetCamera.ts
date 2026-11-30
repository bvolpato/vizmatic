import { circle, film, focusOn, namedBox, resetCamera } from 'vizmatic/stage'

export default film((s) => {
    const detail = s.add(namedBox('one detail', { width: 420, height: 200, size: 60, color: 'orange' }).at(520, -220))
    s.add(circle(380, { stroke: 'grid', width: 4 }))
    s.play(focusOn(s, detail, { duration: 1 }))
    s.play(resetCamera(s, { duration: 1.2 }))
    s.wait(0.6)
})
