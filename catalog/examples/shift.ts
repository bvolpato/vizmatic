import { film, rect, shift } from 'vizmatic/stage'

export default film((s) => {
    const box = s.add(rect(260, 260, { fill: 'blue', stroke: null, radius: 24 }).at(-300, 0))
    s.play(shift(box, 600, -120), { duration: 1.2 })
    s.wait(0.6)
})
