// still: 1.4
import { film, part3d, prop3d, solid3d, mesh3d } from 'vizmatic/stage'

export default film({ bloom: 0.15, background: '#8fb4d8' }, (s) => {
    const train = prop3d.train({ roll: (t) => t * 2, at: (t) => [0, 4 - t * 2, 0], cars: 1, glow: 1 })
    const ground = part3d(mesh3d.sheet((u, v) => [u * 400 - 200, v * 400 - 100, 0], 2, 2), { color: '#6f7f52', rough: 1 })
    s.add(solid3d({
        eye: [9.25, -9.93, 2.96], target: [0, -2, 1.6], lens: 1700, tone: 'film',
        sun: { from: [-0.7, -0.8, 0.9] }, sky: { top: '#6fa3d8', horizon: '#dfe9f2', ground: '#5c6648', strength: 0.9 },
    }).add(ground, train))
    s.wait(3)
})
