import { film, namedBox, popIn, stagger } from 'vizmatic/stage'

export default film((s) => {
    const cards = ['database', 'model', 'user'].map((name, i) => namedBox(name, { width: 420, height: 220, size: 64, color: ['blue', 'teal', 'orange'][i]! }).at((i - 1) * 520, 0))
    s.play(stagger(cards, (card) => popIn(card), { lag: 0.3 }))
    s.wait(0.6)
})
