import { beside, boxOf, dot, draw, fadeIn, film, rect, text } from 'vizmatic/stage'

export default film((s) => {
    const word = s.add(text('Measured', { font: 'serif', size: 220 })), box = boxOf(word)
    s.play(draw(rect(box.width, box.height, { stroke: 'yellow', dash: [16, 14], width: 4 }).at(box.cx, box.cy)))
    s.play(fadeIn([...(['top left', 'bottom right'] as const).map((where) => dot(14, 'yellow').at(...box.point(where))), beside(text(`${Math.round(box.width)} by ${Math.round(box.height)}`, { size: 60, color: 'dim' }), box, 'under', 'normal')]))
    s.wait(1)
})
