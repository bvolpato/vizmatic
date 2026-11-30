import { film, tagTrack, text } from 'vizmatic/stage'

export default film((s) => {
    s.add(tagTrack([{ at: 0, word: 'PLAN', color: 'blue', note: 'the design of March' }, { at: 2, word: 'MEASURED', color: 'green', note: 'the run of June' }], { until: 5, size: 52 }).at(-700, -240))
    s.add(text('Does it cost fewer tokens?', { font: 'serif', size: 100 }))
    s.wait(4)
})
