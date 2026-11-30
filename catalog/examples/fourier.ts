import { film, fourier, fourierPoint, parametric, polyPath, samplePath } from 'vizmatic/stage'

export default film((s) => {
    const square = [[-260, -260], [260, -260], [260, 260], [-260, 260]] as const
    const outline = samplePath(polyPath(square, true), 240)
    for (const [i, terms] of [1, 3, 9, 40].entries()) {
        const series = fourier(outline, { terms })
        s.add(parametric((u) => fourierPoint(series, u), 0, 1, { stroke: ['blue', 'teal', 'yellow', 'orange'][i]!, width: 5, samples: 300 }).at((i - 1.5) * 450, 0).scale(0.72))
    }
    s.wait(1)
})
