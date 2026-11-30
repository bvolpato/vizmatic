import { circle, dot, dynamic, film, line, linear, traced } from 'vizmatic/stage'

export default film((s) => {
    const roll = (t: number) => [-800 + 180 * t, 160 - 180] as const, rim = (t: number) => [roll(t)[0] - 180 * Math.sin(t), roll(t)[1] + 180 * Math.cos(t)] as const, t = s.value(0)
    s.add(line([-960, 160], [960, 160], { stroke: 'dim', width: 4 }))
    s.add(traced(() => rim(t.value), 0, 4.4, { color: 'yellow', width: 6 }), dynamic(() => [circle(180, { stroke: 'blue', width: 5 }).at(...roll(t.value)), dot(15, 'yellow').at(...rim(t.value))]))
    s.play(t.to(8.8, { duration: 4.4, ease: linear }))
    s.wait(0.4)
})
