import { beam, film, halo, particles } from 'vizmatic/stage'

export default film({ background: '#07070b' }, (s) => {
    const lamp = beam({ length: 1250, angle: 0.55, color: '#ffe8c0' }).at(-300, -560).rotate(-0.3)
    s.add(lamp, particles('dust', { lit: lamp, count: 400 }), halo({ radius: 420, color: '#ffe8c0', strength: 0.5 }).at(90, 430).scale([1, 0.24]))
    s.wait(2)
})
