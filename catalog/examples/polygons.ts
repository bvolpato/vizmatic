import { film, noise, polygons } from 'vizmatic/stage'

export default film((s) => {
    for (const [shade, fill] of ['#12324a', '#1d5a78', '#3aa0b8', '#9fe0e0'].entries()) s.add(polygons(Array.from({ length: 900 }, (_, i) => {
        const x = (i % 40 - 19.5) * 50, y = (Math.floor(i / 40) - 11) * 50
        return [[x, y], [x + 46, y], [x + 46, y + 46], [x, y + 46]] as const
    }).filter((_, i) => Math.floor(noise(i % 40 / 7, Math.floor(i / 40) / 7) * 4) === shade), { fill }))
    s.wait(1)
})
