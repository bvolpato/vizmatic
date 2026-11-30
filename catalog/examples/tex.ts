import { film, recolor, tex, write } from 'vizmatic/stage'

export default film((s) => {
    const formula = tex('e^{i\\pi} + 1 = 0', { size: 200 })
    s.play(write(formula))
    s.play(recolor(formula.part('i\\pi')[0]!, 'yellow'))
    s.wait(1)
})
