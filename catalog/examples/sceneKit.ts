import { fadeIn, film, place, row, sceneKit } from 'vizmatic/stage'

export default film((s) => {
    const { area, heading, source, note, chip } = sceneKit({ size: 48 })
    s.add(heading('One kit gives all scenes one face'), source('Our run of June 2026, on 926 questions.'))
    const items = [chip('tokens'), chip('latency'), chip('cost'), note('measured on one machine')]
    s.play(fadeIn(place(row(items, { gap: 'wide' }), area).nodes, { lag: 0.2 }))
    s.wait(1)
})
