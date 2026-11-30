import { film, floor3d, instances3d, mesh3d, solid3d, studio3d } from 'vizmatic/stage'

export default film({ bloom: 0.3, background: '#030406' }, (s) => {
    const side = 40, cells = instances3d(mesh3d.box(0.1, 0.1, 0.06), { color: '#22384c', rough: 0.35 }, side * side, (i, t) => {
        const x = (i % side - (side - 1) / 2) * 0.12, y = (Math.floor(i / side) - (side - 1) / 2) * 0.12, wave = (0.5 + 0.5 * Math.sin(Math.hypot(x, y) * 3 - t * 4)) ** 4
        return { at: [x, y, 0.1 + 0.25 * wave], color: [50 + 160 * wave, 150, 255, 1], glow: 0.9 * wave }
    })
    s.add(solid3d({ ...studio3d({ size: 5 }), eye: [2.4, -6.4, 3.4], target: [0, 0, 0.1], lens: 1600, detail: 1 }).add(floor3d(), cells))
    s.wait(3)
})
