import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const card = prop3d.card({ suit: 'hearts', rank: 'Q', show: (t) => smoothstep(t / 1.4), bend: 0.12 })
    s.add(solid3d({ ...studio3d({ size: 0.097 }), eye: [0.034, -0.11, 0.108], target: [0, 0, 0.001], lens: 1700, lights: [{ at: [-0.097, -0.113, 0.104], reach: 0.63, color: '#fff0dc', strength: 0.9, size: 0.031 }] }).add(floor3d(), card))
    s.wait(3)
})
