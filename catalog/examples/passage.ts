import { film, passage } from 'vizmatic/stage'

export default film((s) => {
    const page = passage('If the error rate stays above 2% after a deploy, roll back within 15 minutes. Then page the incident commander.', { width: 1500, size: 48, title: 'runbook.md' }).at(-750, -220)
    s.play(page.enter())
    s.play(page.mark('within 15 minutes'))
    s.play(page.cut({ by: 'sentence' }), { duration: 1.2 })
    s.wait(1)
})
