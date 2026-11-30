import { bitField, film } from 'vizmatic/stage'

export default film((s) => {
    const address = bitField([{ bits: 10, label: 'directory', color: 'blue' }, { bits: 10, label: 'table', color: 'orange' }, { bits: 12, label: 'offset', color: 'purple' }], { width: 1600, size: 52 })
    s.play(address.enter(), { duration: 1.2 })
    s.wait(1)
})
