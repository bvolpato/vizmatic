import { film, legend } from 'vizmatic/stage'

export default film((s) => {
    s.add(legend([{ label: 'read', color: 'blue' }, { label: 'write', color: 'orange' }, { label: 'delete', color: 'red' }], { size: 64 }))
    s.wait(1)
})
