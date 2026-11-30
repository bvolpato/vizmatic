import { circle, dot, dynamic, film, line } from 'vizmatic/stage'

export default film((s) => {
    const angle = s.value(0)
    s.add(circle(340, { stroke: 'gridStrong', width: 4 }))
    s.add(dynamic(() => {
        const tip = [340 * Math.cos(angle.value), -340 * Math.sin(angle.value)] as const
        return [line([0, 0], tip, { stroke: 'yellow', width: 6 }), line([tip[0], 0], tip, { stroke: 'blue', width: 6 }), line([0, 0], [tip[0], 0], { stroke: 'teal', width: 6 }), dot(16, 'yellow').at(...tip)]
    }))
    s.play(angle.to(Math.PI * 0.3, { duration: 2 }))
    s.wait(0.6)
})
