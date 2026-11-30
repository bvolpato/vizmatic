import { contactShadow, fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const table = material('leather', { light: { from: 'top-left', elevation: 0.7 } })
    const page = material('old-paper', { width: 820, height: 940, age: 0.6 })
    page.write('Here be dragons', { size: 92, font: 'serif', italic: true, at: [0, -260] })
    page.set('rotation', -0.05)
    s.add(table)
    s.play(fadeIn([contactShadow(page), page]), { duration: 0.6 })
    s.wait(2)
})
