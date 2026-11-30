import { film, quote } from 'vizmatic/stage'

export default film((s) => {
    const said = quote('A test that cannot fail tells us nothing.', { by: 'the review', when: '2026-06-02', where: 'notes on evaluation', width: 1400, size: 76, color: 'orange', mark: 'cannot fail' }).at(-700, -130)
    s.play(said.enter(), { duration: 1.6 })
    s.wait(1)
})
