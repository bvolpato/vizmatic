import { film, part3d, prop3d, solid3d, mesh3d } from 'vizmatic/stage'

export default film({ bloom: 0.15, background: '#8fb4d8' }, (s) => {
    const tree = prop3d.tree({ kind: 'leaf', wind: 0.6, seed: 4 })
    const ground = part3d(mesh3d.sheet((u, v) => [u * 400 - 200, v * 400 - 100, 0], 2, 2), { color: '#6f7f52', rough: 1 })
    s.add(solid3d({
        eye: [4.05, -9.58, 3.03], target: [0, 0, 2.4], lens: 1700, tone: 'film',
        sun: { from: [-0.7, -0.8, 0.9] }, sky: { top: '#6fa3d8', horizon: '#dfe9f2', ground: '#5c6648', strength: 0.9 },
    }).add(ground, tree))
    s.wait(3)
})
