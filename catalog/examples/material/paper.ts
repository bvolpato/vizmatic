import { contactShadow, fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const table = material('wood', { light: { from: 'top-left', elevation: 0.7 } })
    const page = material('paper', { width: 820, height: 940 })
    page.write('Field notes', { size: 84, font: 'serif', at: [0, -320] })
    page.write('12 March. Clear sky.', { size: 48, font: 'serif', at: [0, -160] })
    page.write('Two owls, one fox.', { size: 48, font: 'serif', at: [0, -70] })
    page.set('rotation', -0.05)
    s.add(table)
    s.play(fadeIn([contactShadow(page), page]), { duration: 0.6 })
    s.wait(2)
})
