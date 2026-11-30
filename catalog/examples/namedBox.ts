import { fadeIn, film, namedBox } from 'vizmatic/stage'

export default film((s) => {
    const look = { width: 660, height: 240, size: 60 } as const
    s.play(fadeIn([namedBox('virtual machine monitor', { ...look, color: 'blue', sub: 'one process' }).at(-370, 0), namedBox('host kernel', { ...look, color: 'teal', sub: 'Linux 6.1' }).at(370, 0)], { lag: 0.3 }))
    s.wait(1)
})
