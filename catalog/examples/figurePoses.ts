// still: 1.2
import { figure3d, figurePoses, film, mesh3d, part3d, pose3d, solid3d } from 'vizmatic/stage'

export default film({ background: '#1b2130' }, (s) => {
    const floor = part3d(mesh3d.box(40, 40, 0.1), { color: '#3a4152', rough: 1 }, pose3d({ at: [0, 0, -0.05] }))
    const speaker = figure3d({ wear: 'shirt', tie: true, hair: 'side', pose: figurePoses([[0, 'stand'], [0.8, 'point'], [1.6, 'point'], [2.4, 'present']]) })
    s.add(solid3d({ eye: [0.4, -4.2, 1.4], target: [0, 0, 0.95], lens: 2000, soft: 0.025, corners: { reach: 0.06 }, sun: { from: [-0.7, -0.8, 1] } }).add(floor, speaker))
    s.wait(3)
})
