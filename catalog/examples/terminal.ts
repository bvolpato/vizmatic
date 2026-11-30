import { film, recolor, terminal } from 'vizmatic/stage'

export default film((s) => {
    const run = terminal([{ text: 'pnpm test', kind: 'command' }, 'RUN  v5.0.3', '212 passed (212)', 'Duration  8.41s'], { title: 'tests', size: 52 })
    s.play(run.enter())
    s.play(run.type(0), { duration: 0.8 })
    s.play(run.print())
    s.play(recolor(run.find('212 passed'), 'green'))
    s.wait(1)
})
