import { film, highlightSweep, text } from 'vizmatic/stage'

export default film((s) => {
    const line = s.add(text('Read the numbers before the story.', { font: 'serif', size: 110 }))
    s.play(highlightSweep(line), { duration: 1.2 })
    s.wait(0.6)
})
