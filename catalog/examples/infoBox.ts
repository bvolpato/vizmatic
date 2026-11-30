import { fadeIn, film, infoBox } from 'vizmatic/stage'

export default film((s) => {
    const api = infoBox({ title: 'checkout-api', subtitle: 'Go 1.24, 12 pods', size: 72, rows: [{ label: 'port', value: '8443' }, { label: 'p99', value: '41 ms', spark: [3, 4, 3, 5, 4, 6, 4] }, { label: 'cpu', value: '62%', meter: 0.62 }, { label: 'errors', value: '0.02%', tone: 'green' }] })
    s.play(fadeIn(api))
    s.wait(1)
})
