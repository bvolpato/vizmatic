/** The words of a part on one sheet. */
import { fontFor, letters, text, type LettersOptions, type ShaderWords } from '../stage'

/** A character with no picture of its own, such as one that joins two others. */
const SILENT = /[\s\p{Cc}\p{Cf}\p{Variation_Selector}]/u

/** Words one time each, with their numbers, as one texture. A letter that the font does not have stops the film, and is no box. */
export function sheetOf(part: string, words: readonly string[], options: LettersOptions): { numbers: ReadonlyMap<string, number>; sheet: ShaderWords | null } {
    const own = [...new Set(words)].filter((word) => word.trim() !== ''), { weight = 400 } = options
    if (own.length > 0) {
        // The font that it names, or that of the film.
        const { font } = text('', options.font === undefined ? {} : { font: options.font })
        // A text takes a letter that its font does not have from the fonts behind it. They load only where one is needed.
        const drawn = (code: number) => ([font, 'text-serif', 'noto', 'math'] as const).some((family) => fontFor(family, weight).glyphFor(code) !== 0)
        for (const word of own) for (const letter of word.normalize('NFC')) if (!SILENT.test(letter) && !drawn(letter.codePointAt(0)!)) throw new Error(`${part}: the font ${font} has no letter ${JSON.stringify(letter)} of ${JSON.stringify(word)}, and no font of the library has it. Give other letters, or a font with it: registerFont`)
    }
    return { numbers: new Map(own.map((word, i) => [word, i])), sheet: own.length > 0 ? letters(own, options) : null }
}
