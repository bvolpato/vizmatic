import { matScale, mul, rectPath, transformPath, trimPath, type Mat, type Path } from '../geometry'
import { Node } from '../node'
import { dashed, type Shape } from './mask'

/** One thing that a node draws, as the shape that it covers. */
export interface Outlined {
    readonly leaf: Node
    readonly shape: Shape
    /** From the coordinates of the leaf to those of the shape. */
    readonly matrix: Mat
}

/** The outline that a node draws with its own code, such as the one of a material. */
export const outlineKey = Symbol('outline')
export interface HasOutline { readonly [outlineKey]: Path }

const paints = (node: Node, paint: 'fill' | 'stroke'): boolean => node.get(paint) !== null && node.get(`${paint}Opacity`) > 0

/**
 * What a node and its children cover. A fill is its inside, and a line is its width, so a circle with no fill is a ring.
 * `root` is the matrix of the node itself.
 */
export function outlineOf(node: Node, root: Mat = node.localMatrix()): Outlined[] {
    const out: Outlined[] = []
    const visit = (current: Node, matrix: Mat): void => {
        const own = (current as unknown as Partial<HasOutline>)[outlineKey], image = current.get('image')
        if (own) {
            out.push({ leaf: current, shape: { fills: [transformPath(own, matrix)], strokes: [] }, matrix })
            return
        }
        const path = current.get('path')
        if (path && path.length > 0) {
            // A node that draws itself, such as a scalar field, covers its path.
            const fill = paints(current, 'fill') || current.rawOps !== null, width = paints(current, 'stroke') ? current.get('strokeWidth') * matScale(matrix) : 0
            let line: Path = path
            if (width > 0) {
                const from = current.get('trimFrom'), to = current.get('trimTo'), dash = current.get('dash')
                if (from > 0 || to < 1) line = trimPath(line, from, to, current.get('trimEach'))
                if (dash) line = dashed(line, dash, current.get('dashOffset'))
            }
            if (fill || width > 0) {
                out.push({ leaf: current, shape: { fills: fill ? [transformPath(path, matrix)] : [], strokes: width > 0 ? [{ path: transformPath(line, matrix), width, butt: current.get('cap') === 'butt' }] : [] }, matrix })
            }
        } else if (image) out.push({ leaf: current, shape: { fills: [transformPath(rectPath(0, 0, image.width, image.height), matrix)], strokes: [] }, matrix })
        for (const child of current.children) if (child.get('visible')) visit(child, mul(matrix, child.localMatrix()))
    }
    visit(node, root)
    return out
}

/** Many shapes as one. */
export function joined(list: readonly Outlined[]): Shape {
    return { fills: list.flatMap(({ shape }) => shape.fills), strokes: list.flatMap(({ shape }) => shape.strokes) }
}
