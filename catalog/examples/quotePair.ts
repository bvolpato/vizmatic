import { fadeIn, film, place, quotePair, sceneArea } from 'vizmatic/stage'

export default film((s) => {
    const pair = quotePair({ words: 'it is a security issue', by: 'the researchers', color: 'red' }, { words: 'it is a limit of the monitors', by: 'the maintainer', color: 'green' }, { width: 1660, size: 60, versus: 'but' })
    s.play(fadeIn(place(pair, sceneArea())))
    s.wait(1)
})
