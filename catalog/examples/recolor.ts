import { film, recolor, text } from 'vizmatic/stage'

export default film((s) => {
    const words = s.add(text('now it matters', { font: 'serif', size: 190, color: 'dim' }))
    s.play(recolor(words, 'orange'), { duration: 1 })
    s.wait(0.6)
})
