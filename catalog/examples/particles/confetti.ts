// still: 1.1
import { film, particles, text } from 'vizmatic/stage'

export default film((s) => {
    s.add(text('Shipped', { font: 'serif', size: 220 }).at(0, -40))
    const left = particles('confetti', { count: 180, direction: -1.1 }).at(-760, 420), right = particles('confetti', { count: 180, direction: -2.05, seed: 2 }).at(760, 420)
    s.add(left, right)
    s.play(left.fire(), right.fire())
    s.wait(2)
})
