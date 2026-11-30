import { fadeIn, film, tag, text } from 'vizmatic/stage'

export default film((s) => {
    s.add(text('The new format costs 21% fewer tokens.', { font: 'serif', size: 90 }))
    s.play(fadeIn(tag('MEASURED', { note: 'the study of June 2026', color: 'green', size: 48 }).at(-700, -240)))
    s.wait(1)
})
