import { film, scalarField } from 'vizmatic/stage'

export default film((s) => {
    const ripple = scalarField((x, y, t) => Math.sin(4 * Math.hypot(x, y) - 4 * t) * Math.exp(-0.28 * (x * x + y * y)), { x: [-4, 4], y: [-2.25, 2.25], width: 1500, height: 844, domain: [-0.5, 0.8], colors: ['bg', 'blue', 'teal', 'yellow'] })
    s.add(ripple)
    s.wait(2)
})
