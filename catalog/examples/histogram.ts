import { film, histogram, sampleGaussian, seededRandom } from 'vizmatic/stage'

export default film((s) => {
    const random = seededRandom(7), heights = Array.from({ length: 2000 }, () => 0.5 + 0.14 * sampleGaussian(random))
    const chart = histogram(heights, { bins: 24, range: [0, 1], width: 1500, height: 640, labelSize: 38 })
    s.play(chart.fillUp(), { duration: 2 })
    s.play(chart.cutAt(0.7, { label: 'limit', keep: 'above' }))
    s.wait(1)
})
