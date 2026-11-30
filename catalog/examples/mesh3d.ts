import { film, floor3d, mesh3d, part3d, polyPath, pose3d, solid3d } from 'vizmatic/stage'

export default film({ background: '#0a0c12' }, (s) => {
    const { box, capsule, extrude, lathe, tube } = mesh3d, clay = { color: '#c9b79a', rough: 0.7 }, star = polyPath(Array.from({ length: 10 }, (_, i) => [(i % 2 ? 0.22 : 0.5) * Math.sin(i * Math.PI / 5), -(i % 2 ? 0.22 : 0.5) * Math.cos(i * Math.PI / 5)] as const), true)
    const shapes = [box(0.8, 0.8, 0.8, 0.08), capsule([0, 0, -0.35], [0, 0, 0.35], 0.28, 0.28), lathe([[0, -0.5], [0.4, -0.5], [0.18, 0], [0.42, 0.5], [0, 0.5]]), tube(Array.from({ length: 40 }, (_, i) => [0.4 * Math.cos(i / 4), 0.4 * Math.sin(i / 4), i / 40 - 0.5] as const), 0.09), extrude(star, 0.3)]
    s.add(solid3d({ eye: [0, -7, 2.4], target: [0, 0, 0.5], lens: 1700, sun: { from: [-0.6, -0.7, 0.9] } }).add(floor3d(), ...shapes.map((shape, i) => part3d(shape, clay, pose3d({ at: [(i - 2) * 1.35, 0, 0.6], turn: i === 4 ? [Math.PI / 2, 0, 0] : [0, 0, 0.5] })))))
    s.wait(2)
})
