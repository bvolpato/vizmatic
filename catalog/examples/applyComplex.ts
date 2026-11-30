import { applyComplex, complex, complexPlane, film } from 'vizmatic/stage'

export default film((s) => {
    const net = s.add(complexPlane({ unit: 170, x: [-5, 5], y: [-4, 4] }))
    s.play(applyComplex(net, (re, im) => {
        const [x, y] = complex.exp([re / 2, im / 2])
        return [x - 1, y]
    }), { duration: 2 })
    s.wait(0.6)
})
