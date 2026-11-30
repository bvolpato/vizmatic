import { codeBlock, film, morphCode } from 'vizmatic/stage'

export default film((s) => {
    const before = codeBlock('total = 0\\nfor x in xs:\\n    total += x', { size: 72, language: 'python' }), after = codeBlock('total = sum(xs)', { size: 72, language: 'python' })
    s.add(before)
    s.wait(0.5)
    s.play(morphCode(before, after), { duration: 1.4 })
    s.wait(0.8)
})
