import { createElement } from 'react'
import { getThemeColors, SequenceDiagram } from 'vizmatic'
import { draw, film } from 'vizmatic/stage'
import { fromComponent } from 'vizmatic/stage/export'

const diagram = createElement(SequenceDiagram, {
    c: getThemeColors('dark'), participants: [{ id: 'app', label: 'App' }, { id: 'api', label: 'API' }, { id: 'db', label: 'Database' }],
    messages: [{ from: 'app', to: 'api', label: 'GET /cart' }, { from: 'api', to: 'db', label: 'select' }, { from: 'db', to: 'api', label: 'rows' }],
})

export default film(async (s) => {
    const figure = await fromComponent(diagram, { width: 620, height: 300 })
    s.play(draw(figure.scale(2.7), { lag: 0.05 }), { duration: 2 })
    s.wait(1)
})
