import { figure3d, film, mesh3d, part3d, pose3d, solid3d } from 'vizmatic/stage'

export default film({ background: '#1b2130' }, (s) => {
    const floor = part3d(mesh3d.box(40, 40, 0.1), { color: '#3a4152', rough: 1 }, pose3d({ at: [0, 0, -0.05] }))
    const people = [figure3d({ wear: 'suit', tie: true, hair: 'side', pose: 'present', at: [-1.5, 0, 0], turn: 0.3 }), figure3d({ wear: 'lab coat', body: 'woman', hair: 'bun', glasses: 'round', pose: 'think', at: [0, 0.2, 0] }), figure3d({ wear: 'hoodie', hair: 'short', pose: 'wave', at: [1.5, 0, 0], turn: -0.3 })]
    s.add(solid3d({ eye: [0, -5.4, 1.4], target: [0, 0, 0.92], lens: 2000, soft: 0.025, corners: { reach: 0.06 }, sun: { from: [-0.7, -0.8, 1] } }).add(floor, ...people))
    s.wait(2)
})
