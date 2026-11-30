import { contactShadow, film, material, rect, text } from 'vizmatic/stage'

export default film((s) => {
    const desk = material('wood'), note = rect(620, 380, { radius: 22, fill: '#f6f1e4', stroke: null }).at(0, 20)
    s.add(desk, contactShadow(note, { from: 'top-left', height: 26 }), note, text('Wish you were here', { font: 'serif', size: 64, color: '#33302a' }).at(0, 20))
    s.wait(2)
})
