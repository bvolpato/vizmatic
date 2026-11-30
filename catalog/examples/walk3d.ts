// still: 2.2
import { figure3d, film, mesh3d, part3d, pose3d, solid3d, walk3d } from 'vizmatic/stage'

export default film({ background: '#1b2130' }, (s) => {
    const floor = part3d(mesh3d.box(40, 40, 0.1), { color: '#3a4152', rough: 1 }, pose3d({ at: [0, 0, -0.05] })), walk = walk3d([[-2.6, 0.3, 0], [0, 0, 0], [2.4, 0.6, 0]], { from: 0.2 })
    s.add(solid3d({ eye: [0, -5.4, 1.4], target: [0, 0, 0.9], lens: 2000, soft: 0.025, corners: { reach: 0.06 }, sun: { from: [-0.7, -0.8, 1] } }).add(floor, figure3d({ wear: 'coat', body: 'woman', hair: 'bun', walk })))
    s.wait(walk.to + 0.4)
})
