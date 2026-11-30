import { card, fadeIn, film, pictogram, row } from 'vizmatic/stage'

export default film((s) => {
    const look = { width: 520, height: 480, captionLines: 2, titleSize: 52 } as const
    const cards = [card({ title: 'Logs', figure: pictogram('logs', { size: 180, accent: 'yellow' }), caption: 'one line per event', color: 'yellow', ...look }), card({ title: 'Traces', figure: pictogram('traces', { size: 180, accent: 'purple' }), caption: 'the path of one request', color: 'purple', ...look })]
    s.play(...row(cards, { gap: 'loose' }).nodes.map((one) => fadeIn(one, { shift: [0, 24] })))
    s.wait(1)
})
