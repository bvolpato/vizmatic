import { film, floor3d, mesh3d, part3d, pose3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const finishes = [{ color: '#c8402f', rough: 0.7 }, { color: '#e8e2d4', rough: 0.15 }, { color: '#d09a4a', metal: 1, rough: 0.25 }, { color: '#3f4650', metal: 1, rough: 0.5 }]
    s.add(solid3d({ ...studio3d({ size: 4 }), eye: [0, -6.4, 2], target: [0, 0, 0.5], lens: 1700, lights: [{ at: [-3.4, -4, 4], reach: 18, color: '#fff0dc', strength: 1.3, size: 0.9 }] }).add(floor3d(), ...finishes.map((finish, i) => part3d(mesh3d.ball(0.6), finish, pose3d({ at: [(i - 1.5) * 1.5, 0, 0.6] })))))
    s.wait(2)
})
