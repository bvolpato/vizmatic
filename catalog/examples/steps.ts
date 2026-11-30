import { film, steps } from 'vizmatic/stage'

export default film((s) => {
    const strip = steps([{ label: 'plan', note: 'one page' }, { label: 'build', note: 'small steps' }, { label: 'review', note: 'fresh eyes' }, { label: 'ship', note: 'with a check' }], { width: 1700, numbered: true, size: 50 })
    s.play(strip.enter(), { duration: 1.2 })
    s.play(strip.go(2))
    s.wait(1)
})
