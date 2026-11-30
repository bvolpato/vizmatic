import { cameraPath, film, shader, snap } from 'vizmatic/stage'
import { block, studio } from 'vizmatic/parts'

export default film({ fps: 30, bloom: 0, background: '#d9d2c8' }, (s) => {
    // Each block falls into the row, and then its front edge gets its paint and its number.
    const words = block({
        words: ['Each', 'word', 'has', 'its', 'block'], edges: ['1', '2', '3', '4', '5'], ink: '#b3202a', edgeColor: '#1d3f8f',
        at: (t, row) => row.map((place, i) => {
            const fall = snap(t, 0.2 + i * 0.22, { over: 0.03 })
            return { ...place, at: [place.at[0], place.at[1], 0.5 * (1 - fall)], scale: t < 0.2 + i * 0.22 ? 0 : 1, paint: snap(t, 2.2 + i * 0.2, { over: 0 }) }
        }),
    })
    s.add(shader({
        camera: cameraPath([[0, { eye: [0.62, -2.2, 0.86], target: [0.03, 0.12, 0.17], lens: 2500, aperture: 0.01, focus: [0, -0.05, 0.08] }], [6, { eye: [0.38, -1.95, 0.78], target: [0.02, 0.12, 0.16] }]]),
        parts: [studio(), words],
    }))
    s.wait(6)
})
