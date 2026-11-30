import { commas, dynamic, film, text } from 'vizmatic/stage'

export default film((s) => {
    const people = s.value(0)
    s.add(dynamic(() => text(commas(Math.round(people.value)), { size: 200, font: 'mono' })))
    s.play(people.to(21915584, { duration: 2 }))
    s.wait(1)
})
