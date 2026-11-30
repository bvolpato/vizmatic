import { film, matrix, write } from 'vizmatic/stage'

export default film((s) => {
    const m = matrix([[2, 1], [0, 3]], { size: 190 })
    s.play(write(m))
    s.wait(1)
})
