import { film, gridPlane3d, group, panel3d, rect, scene3d, text } from 'vizmatic/stage'

export default film((s) => {
    const view = s.add(scene3d({ eye: [0, -8, 1.6], target: [0, 0, 1.3] })), poster = (word: string, fill: string) => group(rect(420, 560, { fill, stroke: 'ink', width: 6 }), text(word, { font: 'serif', size: 120, color: 'bg' }))
    view.add(gridPlane3d({ x: [-6, 6], y: [-8, 8] }), panel3d(poster('WANTED', 'yellow'), { at: [-1.5, 0, 1.4], facing: [0.8, -1, 0], width: 2 }), panel3d(poster('FOUND', 'teal'), { at: [1.5, 0, 1.4], facing: [-0.8, -1, 0], width: 2 }))
    s.play(view.fly({ eye: [0.6, -6, 1.6] }, { duration: 2 }))
    s.wait(0.4)
})
