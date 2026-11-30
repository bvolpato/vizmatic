import { film, graph } from 'vizmatic/stage'

export default film((s) => {
    const loop = s.add(graph([{ id: 'plan', label: 'plan' }, { id: 'act', label: 'act' }, { id: 'observe', label: 'observe' }, { id: 'answer', label: 'answer', color: 'purple' }].map((node) => ({ ...node, width: 260, height: 100 })), [
        { from: 'plan', to: 'act' }, { from: 'act', to: 'observe' }, { from: 'observe', to: 'plan', label: 'not done' }, { from: 'plan', to: 'answer', label: 'done' },
    ], { fit: true, width: 1800, token: 'plan', labelSize: 46, edgeLabelSize: 34, nodeGap: 160 }))
    s.play(loop.go('act'))
    s.play(loop.setState('act', 'done'))
    s.wait(1)
})
