// still: 0.6
import { chip, connector, film, namedBox } from 'vizmatic/stage'

export default film((s) => {
    const look = { width: 360, height: 180, size: 60 } as const
    const client = s.add(namedBox('client', look).at(-620, 0)), server = s.add(namedBox('server', { ...look, color: 'teal' }).at(620, 0))
    const link = s.add(connector(client, server, { label: 'HTTP', labelSize: 40, width: 5 }))
    s.play(link.send(chip('GET /cart', { size: 40, round: true, anchor: 'center' }), { duration: 1.4 }))
    s.wait(1)
})
