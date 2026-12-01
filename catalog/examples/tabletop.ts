import { film, snap } from 'vizmatic/stage'
import { tabletop, type TableThing } from 'vizmatic/tabletop'

const WORDS = ['The', 'cat', 'sat'], IDS = ['464', '3797', '3332']

export default film({ fps: 30, bloom: 0 }, (s) => {
    tabletop(s, {
        strip: { parts: ['text', 'numbers', 'choose'], at: [0.2, 2.2, 4] },
        things: (t, { row, cut, go }): TableThing[] => [
            // The text is cut, and each block gets its number.
            ...cut(row(WORDS.map((text, i) => ({ text, num: IDS[i]!, painted: go(2.2 + i * 0.2) })), { x: -380, y: 60 }), (i) => snap(t, 0.8 + i * 0.4)),
            { kind: 'label', text: 'token', means: 'a piece of text that has one number', x: -380, y: 330, on: 2.4 },
            // How likely the next word is.
            { kind: 'bars', x: 500, y: 250, w: 620, h: 330, unit: '%', values: [{ name: 'on', value: 61 }, { name: 'in', value: 24 }, { name: 'by', value: 15 }], on: 4 },
        ],
    })
    s.wait(7)
})
