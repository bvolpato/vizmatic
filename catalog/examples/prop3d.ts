import { film, mesh3d, part3d, prop3d, smoothstep, solid3d } from 'vizmatic/stage'

export default film({ background: '#171b26' }, (s) => {
    const top = 0.74
    s.add(solid3d({ eye: [0.2, -1.8, 1.45], target: [0, 0, 0.9], lens: 1900, soft: 0.012, corners: { reach: 0.04 }, sun: { from: [-0.6, -0.5, 1] } }).add(
        part3d(mesh3d.box(12, 12, 0.02), { color: '#2d3344', rough: 1 }), prop3d.desk(), prop3d.lamp({ at: [-0.46, 0.12, top], turn: 0.7, glow: 1 }),
        prop3d.laptop({ at: [0.02, 0.02, top], screen: 'code' }), prop3d.book({ at: [0.46, 0, top], turn: -0.3, open: (t) => smoothstep(t) }),
    ))
    s.wait(2)
})
