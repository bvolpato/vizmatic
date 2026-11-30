import { film, tree } from 'vizmatic/stage'

export default film((s) => {
    const words = s.add(tree({ id: 'the', label: 'The dog', children: [
        { id: 'ran', label: 'ran', weight: 0.6, children: [{ id: 'home', label: 'home', weight: 0.35 }, { id: 'away', label: 'away', weight: 0.33 }] },
        { id: 'slept', label: 'slept', weight: 0.4, children: [{ id: 'soundly', label: 'soundly', weight: 0.9 }, { id: 'late', label: 'late', weight: 0.1 }] },
    ] }, { width: 1700, score: 'product', format: (value) => value.toFixed(2), shown: 0, levelGap: 270, labelSize: 40 }))
    s.play(words.grow(['ran', 'slept']), { duration: 0.8 })
    s.play(words.grow(['home', 'away', 'soundly', 'late']), { duration: 1.2 })
    s.play(words.path('soundly', { color: 'green' }))
    s.wait(1)
})
