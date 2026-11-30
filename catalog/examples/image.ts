import { fadeIn, film, image, rect, text } from 'vizmatic/stage'

// Any PNG. A film that has a file reads it one time with resolveImageAsset('./photo.png').
const FACE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAXUlEQVR42mP4fzHtPyWYAZughpIIVkzQAHwKcckzIEsS62xktQykakY3BMMAXN5AF4cbgK6YWANgYtQ3gNRwoK4BxBiGrh5rLBCrGWc6ICYpoxhAcUqkSl4gNzcCANOJvx8YihAEAAAAAElFTkSuQmCC'

export default film((s) => {
    s.add(rect(760, 820, { fill: '#f4efe2', stroke: null }).at(0, 20).rotate(-0.04))
    s.play(fadeIn(image(FACE, { width: 620 }).at(-10, -40).set('rotation', -0.04)))
    s.add(text('our first user', { font: 'serif', size: 64, color: '#33302a' }).at(16, 350).rotate(-0.04))
    s.wait(1)
})
