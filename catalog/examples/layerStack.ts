import { film, layerStack } from 'vizmatic/stage'

export default film((s) => {
    const model = layerStack([{ label: 'embed', color: 'purple' }, { repeat: 12, label: 'block', layers: [
        { branch: [{ label: 'norm', id: 'norm 1', color: 'yellow' }, { label: 'attention', color: 'orange' }] },
        { branch: [{ label: 'norm', id: 'norm 2', color: 'yellow' }, { label: 'feed forward', color: 'blue' }] },
    ] }, { label: 'unembed', color: 'green' }], { size: 34 })
    s.play(model.enter(), { duration: 1.2 })
    s.play(model.feed([0.6, -0.2, 0.1, 0.4]))
    s.play(model.light('attention'))
    s.wait(1)
})
