// still: 1.4
import { film, material, shift } from 'vizmatic/stage'

export default film((s) => {
    const wall = material('brick', { lamp: { at: [-300, -60], height: 190 } })
    wall.write('LOOK CLOSER', { size: 230, weight: 700 })
    s.add(wall)
    s.play(shift(wall.lamp!, 600, 0), { duration: 3 })
})
