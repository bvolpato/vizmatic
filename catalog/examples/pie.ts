import { fadeIn, film, pie } from 'vizmatic/stage'

export default film((s) => {
    s.play(fadeIn(pie([{ label: 'search', value: 46 }, { label: 'ads', value: 31 }, { label: 'cloud', value: 15 }, { label: 'other', value: 8 }], { radius: 330, labelSize: 42 })))
    s.wait(1)
})
