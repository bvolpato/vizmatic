import { film, plane, warp } from 'vizmatic/stage'

export default film((s) => {
    const net = s.add(plane({ unit: 120 }))
    s.play(warp(net, (x, y) => [x + 70 * Math.sin(y / 130), y + 70 * Math.sin(x / 150)]), { duration: 1.8 })
    s.wait(0.6)
})
