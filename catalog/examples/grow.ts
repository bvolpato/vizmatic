import { film, grow, lagged, rect } from 'vizmatic/stage'

export default film((s) => {
    const bars = [220, 420, 300, 560].map((height, i) => rect(150, height, { fill: 'teal', stroke: null }).at((i - 1.5) * 230, 320 - height / 2))
    s.play(lagged(bars.map((bar) => grow(bar, { from: bar.bottom })), { lag: 0.3 }), { duration: 1.6 })
    s.wait(0.6)
})
