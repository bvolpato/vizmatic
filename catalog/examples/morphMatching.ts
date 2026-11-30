import { film, morphMatching, tex, write } from 'vizmatic/stage'

export default film((s) => {
    const before = tex('a^2 + b^2 = c^2', { size: 170 }), after = tex('a^2 = c^2 - b^2', { size: 170 })
    s.play(write(before))
    s.play(morphMatching(before, after), { duration: 1.4 })
    s.wait(0.8)
})
