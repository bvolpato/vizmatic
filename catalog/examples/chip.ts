import { chip, fadeIn, film } from 'vizmatic/stage'

export default film((s) => {
    const labels = ['virtio', 'KVM', '4 KB'].map((name, i) => chip(name, { size: 80, color: ['green', 'blue', 'orange'][i]!, stroke: ['green', 'blue', 'orange'][i]!, anchor: 'center' }).at((i - 1) * 480, 0))
    s.play(fadeIn(labels, { lag: 0.3 }))
    s.wait(1)
})
