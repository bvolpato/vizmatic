import { beam, film, particles } from 'vizmatic/stage'

export default film({ background: '#0a0806' }, (s) => {
    const lamp = beam({ length: 1300, angle: 0.75, color: '#ffe2b0' }).at(-420, -600).rotate(-0.45)
    s.add(lamp, particles('dust', { lit: lamp, count: 500 }))
    s.wait(4)
})
