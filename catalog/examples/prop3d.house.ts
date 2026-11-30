import { film, part3d, prop3d, smoothstep, solid3d, mesh3d } from 'vizmatic/stage'

export default film({ bloom: 0.35, background: '#141a30' }, (s) => {
    const house = prop3d.house({ glow: 1, light: '#ffd28a', door: (t) => 0.6 * smoothstep(t / 2) })
    const ground = part3d(mesh3d.sheet((u, v) => [u * 400 - 200, v * 400 - 100, 0], 2, 2), { color: '#3a4152', rough: 1 })
    s.add(solid3d({
        eye: [8.26, -12.08, 5.31], target: [0, 0, 2.95], lens: 1700, tone: 'film',
        sun: { from: [-0.8, -0.5, 0.5], color: '#8fa6e8', strength: 0.5 }, sky: { top: '#2a3a66', horizon: '#4a4f74', ground: '#141820', strength: 0.7 },
    }).add(ground, house))
    s.wait(3)
})
