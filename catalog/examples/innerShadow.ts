import { film, innerShadow, material, rectPath, shape, text } from 'vizmatic/stage'

export default film((s) => {
    const slot = rectPath(-420, -150, 840, 300, 40)
    s.add(material('brushed-metal'), shape(slot, { fill: '#20242b', stroke: null }), innerShadow(slot, { depth: 24 }))
    s.add(text('INSERT COIN', { size: 92, weight: 700, color: '#ffb347' }))
    s.wait(2)
})
