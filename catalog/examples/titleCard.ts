import { fadeIn, film, titleCard } from 'vizmatic/stage'

export default film((s) => {
    const opening = titleCard('The speed of light', { eyebrow: 'Chapter 2', subtitle: 'Why nothing goes faster', accent: 'teal', size: 150 })
    s.play(fadeIn(opening))
    s.wait(1.2)
})
