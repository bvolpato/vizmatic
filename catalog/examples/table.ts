import { film, table } from 'vizmatic/stage'

export default film((s) => {
    const results = table(['case', { key: 'old', label: 'old prompt', align: 'center' }, { key: 'fresh', label: 'new prompt', align: 'center' }], [
        { id: 'due', case: 'first page is due', old: { state: 'pass' }, fresh: { state: 'pass' } },
        { id: 'overdue', case: 'page is overdue', old: { state: 'fail' }, fresh: { state: 'pass' } },
        { id: 'sent', case: 'a page was sent before', old: { state: 'pass' }, fresh: { state: 'warn' } },
    ], { size: 50 })
    s.play(results.enter(), { duration: 1.2 })
    s.play(results.light('overdue', 'fresh'))
    s.wait(1)
})
