// still: 5
import { cameraPath, film, hours, shader } from 'vizmatic/stage'
import { castBell, coatFigure, stillWater } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, shader: { grain: 0.04, vignette: 0.2 } }, (s) => {
    const day = hours([[0, 'night'], [3, 'dawn'], [7, { hour: 'day', fog: 1.2 }], [11, 'gold']], { seconds: 3 })
    s.add(shader({
        camera: cameraPath([[0, { eye: [-0.6, -6.5, 1.2], target: [0.2, 0.4, 0.9], lens: 1800, aperture: 0.012 }], [13, { eye: [0.8, -6.2, 1.2], target: [0.2, 0.4, 0.9] }]]),
        exposure: day.uniforms.exposure,
        parts: [stillWater({ light: day, swell: 0.15 }), coatFigure({ at: [{ at: [0.9, 0, -0.06], turn: 0.35 }] }), castBell({ words: ['AUBE'], height: 0.9, green: 0.4, at: [[-0.7, 0.3, 0]] })],
    }))
    s.wait(13)
})
