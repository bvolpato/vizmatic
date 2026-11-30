import { draw, film, fromSvg } from 'vizmatic/stage'

export default film((s) => {
    const logo = fromSvg('<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" fill="none" stroke="#4fd0c0" stroke-width="6"/><path d="M34 66 L54 86 L90 42" fill="none" stroke="#ffd166" stroke-width="10" stroke-linecap="round"/></svg>', { width: 640 })
    s.play(draw(logo), { duration: 1.6 })
    s.wait(1)
})
