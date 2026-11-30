import { film, line3d, scene3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1.1, theta: -0.6, unit: 260 }))
    for (const a of [-1, 1]) for (const b of [-1, 1]) view.add(line3d([a, b, -1], [a, b, 1], { color: 'blue', width: 5 }), line3d([a, -1, b], [a, 1, b], { color: 'teal', width: 5 }), line3d([-1, a, b], [1, a, b], { color: 'yellow', width: 5 }))
    s.play(view.orbit({ theta: 0.2 }, { duration: 3 }))
})
