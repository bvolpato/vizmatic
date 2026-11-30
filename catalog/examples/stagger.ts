import { chip, film, slideIn, stagger } from 'vizmatic/stage'

export default film((s) => {
    const items = ['plan', 'build', 'review', 'ship'].map((word, i) => chip(word, { size: 84, anchor: 'center' }).at(0, (i - 1.5) * 180))
    s.play(stagger(items, (item) => slideIn(item, { from: 'left' }), { lag: 0.3 }), { duration: 2 })
    s.wait(0.6)
})
