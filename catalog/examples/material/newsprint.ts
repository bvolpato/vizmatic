import { contactShadow, fadeIn, film, material } from 'vizmatic/stage'

export default film((s) => {
    const table = material('slate', { light: { from: 'top-left', elevation: 0.7 } })
    const page = material('newsprint', { width: 900, height: 940 })
    page.write('THE MORNING WIRE', { size: 76, font: 'serif', weight: 600, at: [0, -360] })
    page.write('Models learn to wait', { size: 64, font: 'serif', at: [0, -220] })
    page.set('rotation', -0.05)
    s.add(table)
    s.play(fadeIn([contactShadow(page), page]), { duration: 0.6 })
    s.wait(2)
})
