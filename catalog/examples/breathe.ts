import { breathe, film, svgPath } from 'vizmatic/stage'

export default film((s) => {
    const heart = s.add(svgPath('M0 90C-110 10 -90 -70 -40 -70C-15 -70 0 -50 0 -35C0 -50 15 -70 40 -70C90 -70 110 10 0 90Z', { fill: 'red', stroke: null }).scale(3.4))
    s.play(breathe(heart, { scale: 1.1, cycles: 3, duration: 3 }))
})
