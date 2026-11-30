// still: 1.6
import { circle, film, rect, shots, text } from 'vizmatic/stage'

export default film((s) => {
    const page = (color: string, word: string) => [rect(1920, 1080, { fill: color, stroke: null }), circle(330, { stroke: 'ink', width: 8 }), text(word, { font: 'serif', size: 190 })]
    shots(s, [
        [0, () => page('#16324a', 'wide')],
        [1.2, () => page('#4a2a16', 'near')],
        [2.2, () => page('#1d3a24', 'hands'), 'the hands'],
    ], { end: 3.4 })
})
