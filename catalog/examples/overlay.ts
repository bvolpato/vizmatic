// still: 1.75
import { film, rect, text } from 'vizmatic/stage'
import { flyingDrops, overlay, stream } from 'vizmatic/parts'

export default film({ fps: 30, background: '#12161f' }, (s) => {
    /** A card with a word. It gives its right side. */
    const token = (word: string, x: number, y: number): [number, number] => {
        const ink = text(word, { size: 64, weight: 700, color: '#1b1e26' }), wide = ink.width + 70
        s.add(rect(wide, 120, { radius: 18, fill: '#f2ede2', stroke: null }).at(x, y), ink.at(x, y))
        return [x + wide / 2, y]
    }
    const from = ['An', 'elephant', 'has'].map((word, i) => token(word, -560, 230 * (i - 1)))
    token('trunk', 600, 0)
    s.add(overlay([
        stream({ from, to: [480, 0], amount: [0.03, 1, 0.1], bow: [0, 0], width: 110, at: 0.4, arrive: 1.5 }),
        flyingDrops({ kind: 'sparks', from: [480, 0], way: [-1, -0.4], at: 1.5, reach: 420 }),
    ]))
    s.wait(3)
})
