// still: 2
import { film, hours, shader } from 'vizmatic/stage'
import { farWorld, signs, type Sign } from 'vizmatic/parts'

const months = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER']
const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

export default film({ fps: 30, bloom: 0.1 }, (s) => {
    const board: Sign[] = [
        { at: [0, 0.12, 1.15], size: [2.5, 0.05, 1.5], material: 'wood', color: '#9a744a' },
        ...[-1.15, 1.15].map((x): Sign => ({ at: [x, 0.17, 0.7], form: 'post', size: [0.07, 0.07, 2.4], material: 'wood' })),
    ]
    months.forEach((word, i) => {
        const x = -0.9 + 0.6 * (i % 4), z = 1.58 - 0.45 * Math.floor(i / 4)
        board.push(
            { at: [x, 0.055, z], size: [0.48, 0.012, 0.24], roll: 0.035 * Math.sin(i * 2), material: i % 3 === 2 ? 'enamel' : 'paper', word, line: `${days[i]} days` },
            { at: [x, 0.03, z + 0.105], form: 'ball', size: [0.026, 0.026, 0.026], material: 'metal' },
        )
    })
    s.add(shader({
        camera: (t) => ({ eye: [0.74 - 0.12 * t, -2.7, 1.45], target: [0, 0, 1.12], lens: 1500 }),
        parts: [
            farWorld({ light: hours([[0, { hour: 'day', fog: 0.15 }]]), ground: '#6d7a48' }),
            signs({ words: [...months, '28 days', '30 days', '31 days'], at: board }),
        ],
    }))
    s.wait(5)
})
