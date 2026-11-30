import { film, streamLines } from 'vizmatic/stage'

export default film((s) => {
    s.add(streamLines((x, y) => [1, Math.sin(x) * 0.9 - y * 0.15]))
    s.wait(3)
})
