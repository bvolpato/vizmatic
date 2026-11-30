import { codeBlock, film, recolor, write } from 'vizmatic/stage'

export default film((s) => {
    const lines = ['function mid(lo: number, hi: number) {', '    // no overflow', '    return lo + (hi - lo) / 2', '}']
    const block = codeBlock(lines.join('\n'), { size: 60 })
    s.play(write(block))
    for (const glyph of block.find('(hi - lo) / 2')) s.play(recolor(glyph, 'yellow', { duration: 0.02 }))
    s.wait(1)
})
