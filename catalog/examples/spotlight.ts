import { film, namedBox, spotlight } from 'vizmatic/stage'

export default film((s) => {
    const boxes = ['plan', 'build', 'review', 'ship'].map((name, i) => s.add(namedBox(name, { width: 380, height: 200, size: 70, color: 'teal' }).at((i - 1.5) * 440, 0)))
    s.play(spotlight(boxes[2]!))
    s.wait(1)
})
