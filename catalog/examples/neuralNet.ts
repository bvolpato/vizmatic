import { draw, film, neuralNet } from 'vizmatic/stage'

export default film((s) => {
    s.play(draw(neuralNet([4, 6, 6, 2], { width: 1300, height: 800, radius: 34, edgeOpacity: 0.5 })), { duration: 2 })
    s.wait(1)
})
