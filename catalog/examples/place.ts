import { chip, film, place, rect, sceneArea } from 'vizmatic/stage'

export default film((s) => {
    const area = sceneArea()
    s.add(rect(area.width, area.height, { stroke: 'gridStrong', radius: 20, width: 3 }).at(area.cx, area.cy))
    for (const where of ['top left', 'top right', 'center', 'bottom left', 'bottom right'] as const) s.add(place(chip(where, { size: 52 }), area.inset('normal'), where))
    s.wait(1)
})
