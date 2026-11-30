import { arrayCells, film, indicate } from 'vizmatic/stage'

export default film((s) => {
    const list = s.add(arrayCells([3, 1, 4, 1, 5, 9, 2], { cell: 190, size: 90, gap: 12, indices: true, indexSize: 40 }))
    s.play(indicate(list.cell(5)))
    s.wait(1)
})
