import { applyComplex, complex, complexPlane, film } from 'vizmatic/stage'

export default film((s) => {
    const grid = s.add(complexPlane({ unit: 170, x: [-5, 5], y: [-4, 4] }))
    s.play(applyComplex(grid, (re, im) => {
        const [x, y] = complex.pow([re, im], 2)
        return [x / 2.2, y / 2.2]
    }), { duration: 2.4 })
    s.wait(0.6)
})
