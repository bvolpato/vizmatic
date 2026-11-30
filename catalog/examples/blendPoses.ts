import { blendPoses, figure3d, film, mesh3d, part3d, pose3d, solid3d } from 'vizmatic/stage'

export default film({ background: '#1b2130' }, (s) => {
    const floor = part3d(mesh3d.box(40, 40, 0.1), { color: '#3a4152', rough: 1 }, pose3d({ at: [0, 0, -0.05] }))
    const steps = [0, 0.33, 0.67, 1].map((u, i) => figure3d({ wear: 'sweater', hair: 'short', pose: blendPoses('stand', 'cheer', u), at: [(i - 1.5) * 1.2, 0, 0] }))
    s.add(solid3d({ eye: [0, -6, 1.5], target: [0, 0, 1], lens: 2000, soft: 0.025, corners: { reach: 0.06 }, sun: { from: [-0.7, -0.8, 1] } }).add(floor, ...steps))
    s.wait(2)
})
