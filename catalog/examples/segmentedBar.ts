import { film, segmentedBar } from 'vizmatic/stage'

export default film((s) => {
    const context = segmentedBar([{ name: 'system', value: 1200 }, { name: 'tools', value: 2400 }, { name: 'history', value: 8200, color: 'orange' }, { name: 'question', value: 640, color: 'purple' }], { width: 1700, capacity: 16000, title: 'context window, in tokens', free: 'free', size: 40 })
    s.play(context.enter(), { duration: 1.6 })
    s.play(context.resize('history', 4100), { duration: 1.2 })
    s.wait(1)
})
