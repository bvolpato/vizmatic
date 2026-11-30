// still: 1.2
import { connector, film, flowStream, namedBox } from 'vizmatic/stage'

export default film((s) => {
    const a = s.add(namedBox('sensor', { width: 340, height: 180, size: 60 }).at(-620, 0)), b = s.add(namedBox('store', { width: 340, height: 180, size: 60, color: 'teal' }).at(620, 0)), link = s.add(connector(a, b, { width: 5 }))
    s.play(flowStream(link, { count: 5, color: 'teal' }), { duration: 2.4 })
})
