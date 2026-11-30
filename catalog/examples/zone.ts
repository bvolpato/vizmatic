import { fadeIn, film, namedBox, zone } from 'vizmatic/stage'

export default film((s) => {
    const look = { width: 360, height: 130, size: 44 } as const
    const guest = zone([namedBox('guest kernel', { ...look, color: 'teal' }).at(-40, -90), namedBox('your code', look).at(-40, 90)], { title: 'microVM', color: 'teal', titleSize: 40 })
    s.play(fadeIn(zone([guest, namedBox('devices', { ...look, color: 'purple' }).at(480, 0)], { title: 'jail', color: 'yellow', dash: true, titleSize: 40, padding: 60 }).at(0, 0)))
    s.wait(1)
})
