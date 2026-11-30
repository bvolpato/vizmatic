import { film, rect, to } from 'vizmatic/stage'

export default film((s) => {
    const box = s.add(rect(260, 260, { fill: 'blue', stroke: null, radius: 30 }).at(-520, 0))
    s.play(to(box, (node) => node.moveTo([520, 0]).rotate(Math.PI / 4).scale(1.6).color('orange')), { duration: 1.6 })
    s.wait(0.6)
})
