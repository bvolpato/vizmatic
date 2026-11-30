import { film, floor3d, prop3d, smoothstep, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.2, background: '#05070b' }, (s) => {
    const parcel = prop3d.parcel({ open: (t) => smoothstep(t / 1.8) })
    s.add(solid3d({ ...studio3d({ size: 0.44 }), eye: [0.56, -0.91, 0.61], target: [0, 0, 0.134], lens: 1700, lights: [{ at: [-0.73, -0.84, 0.91], reach: 4.69, color: '#fff0dc', strength: 1.3, size: 0.23 }] }).add(floor3d(), parcel))
    s.wait(3)
})
