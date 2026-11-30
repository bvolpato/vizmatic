import { capAscent, fallbackGlyph, fontFor, glyphPath, type FontFamily, type FontWeight, type LoadedFont } from './font'
import { Node } from './node'
import { pathBounds, polyPath, reverseRing, transformPath, type Path } from './geometry'
import { toPaint, type ColorInput } from './color'
import { clock, LIBRARY_FONT } from './track'

export interface TextOptions {
    /** Font size, in stage pixels. Defaults to 40. */
    size?: number
    /** Defaults to the `font` of the film, and to sans in a film that has none. */
    font?: FontFamily
    /** How heavy the letters are. Defaults to 400. */
    weight?: FontWeight
    italic?: boolean
    /** Defaults to ink. */
    color?: ColorInput
    /** Line alignment inside the block. Defaults to left. */
    align?: 'left' | 'center' | 'right'
    /**
     * The point of the block that `.at(x, y)` places: its left edge, its middle, or its right edge.
     * The default is the middle. The height of the point does not change, so labels with
     * different anchors on one `y` share a baseline. The block also scales and rotates about it.
     */
    anchor?: 'left' | 'center' | 'right'
    /** Wrap to this width, in stage pixels. */
    maxWidth?: number
    /** Line height as a multiple of size. Defaults to 1.3. */
    leading?: number
    /** Extra space between letters, as a fraction of size. Defaults to 0. */
    tracking?: number
    uppercase?: boolean
}

/**
 * A line or block of text as real vector glyphs. Each glyph is its own child, so
 * text can be handwritten, staggered, or morphed. `.chars` lists them in order.
 */
export class TextNode extends Node {
    readonly chars: Node[] = []
    source = ''
    /** The font of the text: the font that it names, or the font of the film. `text()` records it when it makes the node. */
    font: FontFamily = LIBRARY_FONT
    /** The size of the text, in the pixels of the node. `text()` records it. */
    size = 0
    /** The advance width of the widest line in local node units. */
    advanceWidth = 0
    /** The y of the base line of the first line, in the coordinates of the node. A row of the layout puts texts of two sizes on one base line with it. */
    readonly baseline = 0
    /**
     * The top and the bottom of the letters of the font at the size of the text, in the coordinates of the
     * node: the highest letter over the first base line, and the lowest one under the last. It is the same for
     * every text of one font and one size, whatever its letters. The layout measures the room over and under
     * a text from it, so a named gap is even from row to row.
     */
    letters: readonly [top: number, bottom: number] = [0, 0]

    /** Glyph nodes whose characters match, such as every "x". */
    find(fragment: string): Node[] {
        const needle = Array.from(fragment.replace(/\s/g, ''))
        if (needle.length === 0) return []
        const keys = this.chars.map((glyph) => glyph.data['key'] as string)
        const out: Node[] = []
        for (let at = 0; at <= keys.length - needle.length; at++) {
            let match = true
            for (let j = 0; j < needle.length; j++) {
                if (keys[at + j] !== needle[j]) { match = false; break }
            }
            if (match) out.push(...this.chars.slice(at, at + needle.length))
        }
        return out
    }
}

/** Where the outline of a letter of a text comes from, and how far its middle is from the origin of the glyph. */
export interface GlyphSource { font: LoadedFont; glyph: number; x: number; y: number }
const glyphs = new WeakMap<Node, GlyphSource>()

/** The glyph of one letter of a text. */
export const glyphOf = (leaf: Node): GlyphSource | undefined => glyphs.get(leaf)

/** Glyphs center on their own origin, so each one scales and rotates about itself. */
function centered(path: Path): { path: Path; x: number; y: number } {
    const b = pathBounds(path)
    if (!b) return { path, x: 0, y: 0 }
    const x = b.x + b.width / 2, y = b.y + b.height / 2
    return { path: transformPath(path, [1, 0, 0, 1, -x, -y]), x, y }
}

/**
 * The font that the film names, or null in a film that names none and outside a film. It is for a label that
 * an object set in mono before films had a font, such as the label of a connector: `font ?? filmFont() ?? 'mono'`
 * follows a film that names a font, and leaves a film that names none as it was.
 */
export function filmFont(): FontFamily | null {
    return clock.font
}

/** The height of the line box of one line of text, in text sizes. The layout measures a text by its line box. */
const LINE_BOX = 1.2

const letterLines = new WeakMap<LoadedFont, readonly [over: number, under: number]>()

/**
 * How far the letters of a font go over and under the base line, as parts of the text size: the highest and
 * the lowest point of its ASCII letters, digits and signs. A text with tails and a text with none have the
 * same two lines.
 */
function linesOf(font: LoadedFont): readonly [over: number, under: number] {
    let lines = letterLines.get(font)
    if (!lines) {
        let over = 0, under = 0
        for (let code = 33; code < 127; code++) {
            const glyph = font.glyphFor(code)
            // Glyph 0 is the empty box of a sign that the font does not have.
            if (glyph === 0) continue
            for (const contour of font.outline(glyph)?.contours ?? []) {
                for (let i = 1; i < contour.length; i += 2) {
                    over = Math.max(over, contour[i]!)
                    under = Math.max(under, -contour[i]!)
                }
            }
        }
        letterLines.set(font, lines = [over / font.unitsPerEm, under / font.unitsPerEm])
    }
    return lines
}

/** The empty box of a character that no font has: as wide as the place that it takes, and as high as a capital. */
function missingBox(advance: number, size: number): Path {
    const w = Math.max(advance, size * 0.3) * 0.8, h = size * 0.7, t = size * 0.05, x = (Math.max(advance, size * 0.3) - w) / 2
    const box = (a: number, b: number, c: number, d: number) => polyPath([[a, b], [c, b], [c, d], [a, d]], true)
    return [...box(x, -h, x + w, 0), ...box(x + t, -h + t, x + w - t, -t).map(reverseRing)]
}

export function text(content: string, options: TextOptions = {}): TextNode {
    const size = options.size ?? 40
    const family = options.font ?? clock.font ?? LIBRARY_FONT
    const weight = options.weight ?? 400
    const italic = options.italic ?? false
    const font = fontFor(family, weight, italic)
    const scale = size / font.unitsPerEm
    const tracking = (options.tracking ?? 0) * size
    const leading = (options.leading ?? 1.3) * size
    const paint = toPaint(options.color ?? 'ink')
    const source = options.uppercase ? content.toUpperCase() : content

    type Placed = { font: LoadedFont; glyph: number; x: number; char: string }
    const measureWord = (word: string): { glyphs: Placed[]; width: number } => {
        const glyphs: Placed[] = []
        let x = 0, previous = 0, previousFont: LoadedFont | null = null
        for (const char of word) {
            const code = char.codePointAt(0)!
            let owner = font, glyph = font.glyphFor(code)
            if (glyph === 0) {
                const found = fallbackGlyph(family, code, weight, italic)
                if (found) {
                    owner = found.font
                    glyph = found.glyph
                }
            }
            const ownerScale = size / owner.unitsPerEm
            // Kerning pairs exist only inside one font.
            if (previous && previousFont === owner) x += owner.kern(previous, glyph) * ownerScale
            glyphs.push({ font: owner, glyph, x, char })
            x += owner.advance(glyph) * ownerScale + tracking
            previous = glyph
            previousFont = owner
        }
        return { glyphs, width: x }
    }

    const lines: { glyphs: Placed[]; width: number }[] = []
    const space = font.advance(font.glyphFor(32)) * scale + tracking
    for (const paragraph of source.split('\n')) {
        let line: Placed[] = []
        let width = 0
        let started = false
        for (const word of paragraph.split(' ')) {
            const measured = measureWord(word)
            const gap = started ? space : 0
            if (options.maxWidth !== undefined && line.length > 0 && width + gap + measured.width > options.maxWidth) {
                lines.push({ glyphs: line, width })
                line = []
                width = 0
                started = false
            }
            const offset = width + (started ? space : 0)
            for (const glyph of measured.glyphs) line.push({ ...glyph, x: glyph.x + offset })
            width = offset + measured.width
            started = true
        }
        lines.push({ glyphs: line, width })
    }

    const blockWidth = Math.max(0, ...lines.map((line) => line.width))
    const align = options.align ?? 'left'
    const node = new TextNode()
    node.source = content
    node.font = family
    lines.forEach((line, row) => {
        const start = align === 'left' ? 0 : align === 'center' ? (blockWidth - line.width) / 2 : blockWidth - line.width
        for (const placed of line.glyphs) {
            let path = glyphPath(placed.font, placed.glyph, size)
            // A font can have no box for the characters that it does not have. A lost character must be seen.
            if (path.length === 0 && placed.glyph === 0 && /[^\p{Z}\p{Cc}\p{Cf}]/u.test(placed.char)) path = missingBox(placed.font.advance(0) * size / placed.font.unitsPerEm, size)
            if (path.length === 0) continue
            const shape = centered(path)
            const leaf = new Node(shape.path).at(start + placed.x + shape.x, row * leading + shape.y)
            leaf.base.fill = paint
            leaf.base.trimEach = true
            leaf.data['key'] = placed.char
            glyphs.set(leaf, { font: placed.font, glyph: placed.glyph, x: shape.x, y: shape.y })
            // The outline has its middle at the origin. The film check reads where the base line is.
            leaf.data['base'] = -shape.y
            // Glyph 0 draws the font's empty box. The film check reports it.
            if (placed.glyph === 0) leaf.data['missingGlyph'] = true
            node.chars.push(leaf)
            node.children.push(leaf)
            leaf.parent = node
        }
    })
    // Put the anchor of the block on the node's origin, so `.at(x, y)` places that point: the middle by default.
    const ascent = capAscent(font) * scale
    const height = (lines.length - 1) * leading
    const anchor = options.anchor ?? 'center'
    node.base.px = anchor === 'left' ? 0 : anchor === 'right' ? blockWidth : blockWidth / 2
    node.base.py = height / 2 - ascent * 0.36
    node.data['size'] = size
    node.size = size
    node.advanceWidth = blockWidth
    // The line box of the block, for the layout: its advance width, and 1.2 text sizes for one line, around
    // the middle of the capital letters. The box holds the letters that go under the base line, so a gap
    // from the box is a gap from the ink.
    const half = (height + size * LINE_BOX) / 2
    node.layoutBox = [0, node.base.py - half, blockWidth, node.base.py + half]
    const [over, under] = linesOf(font)
    node.letters = [-over * size, height + under * size]
    return node
}
