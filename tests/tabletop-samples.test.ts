import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import * as parts from '../src/parts'
import * as stage from '../src/stage'
import { checkFilm, compileFilm, type FilmDefinition } from '../src/stage'
import * as tabletop from '../src/tabletop'

/** The films of a page, as a reader copies them. */
function filmsOf(file: string): { source: string; film: () => FilmDefinition }[] {
    const modules: Record<string, unknown> = { 'vizmatic/stage': stage, 'vizmatic/parts': parts, 'vizmatic/tabletop': tabletop }
    const beat = (text: string) => ({ say: text, text, duration: 4, hold: 0.4, words: text.split(' ').map((word, i, all) => ({ text: word, start: i * 4 / all.length, end: (i + 1) * 4 / all.length })) })
    const timing = { draft: true, intro: 0, lead: 0.6, gap: 0.4, tail: 0.5, scenes: [{ id: 'cut', title: 'Cut', beats: [beat('A text is cut into blocks')] }, { id: 'number', title: 'Number', beats: [beat('Each block gets a number')] }] }
    return [...readFileSync(file, 'utf8').matchAll(/```(?:ts|film)[^\n]*\n([\s\S]*?)```/g)].map(([, source]) => ({
        source: source!,
        film: () => {
            const module = { exports: {} as { default?: FilmDefinition } }, { outputText } = ts.transpileModule(source!, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } })
            new Function('module', 'exports', 'require', 'timing', outputText)(module, module.exports, (name: string) => modules[name], timing)
            return module.exports.default!
        },
    }))
}

describe('the samples of the tabletop', () => {
    for (const file of ['docs/guides/tabletop.md', 'plugins/vizmatic/skills/vizmatic/references/tabletop.md']) it(`run, and have no finding: ${file}`, async () => {
        const films = filmsOf(file), before = process.env.VIZMATIC_TABLETOP
        expect(films.length).toBeGreaterThan(0)
        try {
            for (const { source, film } of films) for (const view of ['flat', 'solid']) {
                process.env.VIZMATIC_TABLETOP = view
                const report = await checkFilm(await compileFilm(film()))
                expect(report.diagnostics.map(({ code, message }) => `${code} ${message}`), `${view}:\n${source}`).toEqual([])
            }
        } finally { if (before === undefined) delete process.env.VIZMATIC_TABLETOP; else process.env.VIZMATIC_TABLETOP = before }
    }, 120_000)
})
