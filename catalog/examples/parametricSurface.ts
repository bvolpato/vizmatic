import { film, parametricSurface, scene3d } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ phi: 1, theta: 0.4, unit: 170 }))
    view.add(parametricSurface((u, v) => [(2 + 0.8 * Math.cos(v)) * Math.cos(u), (2 + 0.8 * Math.cos(v)) * Math.sin(u), 0.8 * Math.sin(v)], [0, Math.PI * 2], [0, Math.PI * 2], { resolution: 36, colors: ['purple', 'blue'] }))
    s.play(view.orbit({ theta: 1.4 }, { duration: 3 }))
})
