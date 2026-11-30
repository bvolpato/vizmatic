import { dot, film, lagged, popIn } from 'vizmatic/stage'

export default film((s) => {
    const dots = Array.from({ length: 7 }, (_, i) => dot(14 + i * 9, ['blue', 'teal', 'green', 'yellow', 'orange', 'red', 'purple'][i]!).at((i - 3) * 220, 0))
    s.play(lagged(dots.map((one) => popIn(one)), { lag: 0.2 }))
    s.wait(1)
})
