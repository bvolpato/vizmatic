import { chipRow, fadeIn, film } from 'vizmatic/stage'

export default film((s) => {
    s.play(fadeIn(chipRow(['KVM', 'seccomp', 'cgroups', 'namespaces', 'virtio', 'a jailer', 'rate limiters'], { maxWidth: 1400, size: 62, anchor: 'center' }).at(0, -60)))
    s.wait(1)
})
