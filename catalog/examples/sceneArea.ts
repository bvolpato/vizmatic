import { film, place, rect, sceneArea, text } from 'vizmatic/stage'

export default film((s) => {
    const [left, right] = sceneArea().columns([2, 1])
    for (const [region, name, color] of [[left!, 'two thirds', 'blue'], [right!, 'one third', 'orange']] as const) {
        s.add(rect(region.width, region.height, { stroke: color, fill: 'surface', radius: 24, width: 4 }).at(region.cx, region.cy), place(text(name, { size: 64 }), region))
    }
    s.wait(1)
})
