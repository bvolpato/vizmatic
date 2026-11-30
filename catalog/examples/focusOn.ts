import { film, focusOn, namedBox } from 'vizmatic/stage'

export default film((s) => {
    const services = ['gateway', 'orders', 'payments', 'stock'].map((name, i) => s.add(namedBox(name, { width: 360, height: 180, size: 56, color: ['blue', 'teal', 'orange', 'purple'][i]! }).at((i % 2 - 0.5) * 900, (Math.floor(i / 2) - 0.5) * 520)))
    s.play(focusOn(s, services[2]!, { padding: 180, duration: 1.4 }))
    s.wait(0.8)
})
