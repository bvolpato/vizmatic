import { epicycles, film, fourier, linear, polyPath, samplePath } from 'vizmatic/stage'

export default film((s) => {
    const star = Array.from({ length: 10 }, (_, i) => [(i % 2 ? 170 : 400) * Math.sin(i * Math.PI / 5), -(i % 2 ? 170 : 400) * Math.cos(i * Math.PI / 5)] as const), u = s.value(0)
    s.add(epicycles(fourier(samplePath(polyPath(star, true), 400), { terms: 60 }), { u: () => u.value }))
    s.play(u.to(0.86, { duration: 5, ease: linear }))
    s.wait(0.4)
})
