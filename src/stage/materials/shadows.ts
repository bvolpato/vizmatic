import { invert, matScale, mul, type Mat, type Path } from '../geometry'
import { Node, objectName } from '../node'
import { said } from '../objects/util'
import type { DrawOp } from '../display'
import type { BlendMode } from '../node'
import { farLight, outlineOf, shapeOf, type LightSide, type MaterialLight } from './material'
import { softShadow } from './shadow'

export interface ContactShadowOptions {
    /** The side that the light comes from, as for a material. Defaults to top-left. */
    from?: LightSide | number
    /** How far the object stands over the surface, in stage pixels. A larger one is farther away and softer. Defaults to 12. */
    height?: number
    /** How dark the shadow is, from 0 to 1. Defaults to 0.65. */
    opacity?: number
    /** Where the object touches the surface, there is a thin dark line. False for an object that hangs over it. Defaults to true. */
    touches?: boolean
}

export interface InnerShadowOptions {
    /** The side that the light comes from, as for a material. Defaults to top-left. */
    from?: LightSide | number
    /** How deep the hollow is, in stage pixels. Defaults to 10. */
    depth?: number
    /** How dark the shadow is, from 0 to 1. Defaults to 0.6. */
    opacity?: number
}

function check(owner: string, name: string, value: number, low: number, high: number, what: string): number {
    if (!Number.isFinite(value) || value < low || value > high) throw new Error(`${owner}: ${name} is ${said(value)}. Give ${what}, from ${low} to ${high}`)
    return value
}

function push(ops: DrawOp[], node: Node, shade: ReturnType<typeof softShadow>, m: Mat, alpha: number, blend: BlendMode): void {
    if (alpha <= 0.002) return
    ops.push({ kind: 'image', image: shade.image, matrix: [m[0], m[1], m[2], m[3], m[4] + m[0] * shade.x + m[2] * shade.y, m[5] + m[1] * shade.x + m[3] * shade.y], alpha, blend, node })
}

/** The shadow of an object on the surface under it. See `contactShadow`. */
class ContactShadow extends Node {
    target: Node
    private paths: { path: Path } | null = null
    constructor(target: Node, readonly settings: Required<ContactShadowOptions>, readonly light: { x: number; y: number }) {
        super()
        this.target = target
        this.data['decoration'] = true
        objectName(this, 'contact shadow')
        this.rawOps = function (this: ContactShadow, matrix, alpha, ops, blend) { this.paint(matrix, alpha, ops, blend ?? 'normal') }
    }
    /** The outline of the object in its own coordinates. */
    private outline(): Path {
        return (this.paths ??= { path: outlineOf(this.target).flatMap(({ path }) => path).map((ring) => ring) }).path
    }
    private paint(matrix: Mat, alpha: number, ops: DrawOp[], blend: BlendMode): void {
        let shown = alpha
        for (let up: Node | null = this.target; up; up = up.parent) {
            if (!up.get('visible')) return
            // The shadow is in the same group as its object, so the groups that hold both are in its own alpha.
            if (!holds(up, this)) shown *= up.get('opacity')
        }
        // The outline has the matrix that the object had when it was read. Take it out, and put in the matrix of now.
        const world = this.target.parent ? this.target.parent.worldMatrix() : ([1, 0, 0, 1, 0, 0] as Mat)
        const now = mul(mul(matrix, invert(this.worldMatrix())), world)
        const rest = this.rest ??= invert(this.target.localMatrix())
        const m = mul(mul(now, this.target.localMatrix()), rest)
        const { height, opacity, touches } = this.settings, view = matScale(now)
        const shift = (far: number): Mat => [m[0], m[1], m[2], m[3], m[4] - this.light.x * far * view, m[5] - this.light.y * far * view]
        push(ops, this, softShadow(this.outline(), Math.max(3, height * 1.1)), shift(height), shown * opacity * 0.8, blend)
        if (touches) push(ops, this, softShadow(this.outline(), Math.max(2, height * 0.28)), shift(height * 0.22), shown * opacity * 0.75, blend)
    }
    private rest: Mat | null = null
}

function holds(group: Node, node: Node): boolean {
    for (let up: Node | null = node; up; up = up.parent) if (up === group) return true
    return false
}

/**
 * The shadow of an object that lies on a surface or hangs over it. Add it before the object: `s.add(contactShadow(card), card)`.
 * It follows the object, and it fades with it.
 */
export function contactShadow(target: Node, options: ContactShadowOptions = {}): Node {
    if (!(target instanceof Node)) throw new Error(`contactShadow: the target is ${said(target)}. Give the node that throws the shadow`)
    const settings = {
        from: options.from ?? 'top-left', touches: options.touches ?? true,
        height: check('contactShadow', 'height', options.height ?? 12, 0, 400, 'stage pixels over the surface'),
        opacity: check('contactShadow', 'opacity', options.opacity ?? 0.65, 0, 1, 'a part'),
    }
    if (outlineOf(target).length === 0) throw new Error('contactShadow: the target has no shape. Give a node with a path, a picture or a material')
    return new ContactShadow(target, settings, side('contactShadow', settings.from))
}

function side(owner: string, from: LightSide | number): { x: number; y: number } {
    const light: MaterialLight = { from, height: 45 }, { x, y } = farLight(owner, light), length = Math.sqrt(x * x + y * y)
    return { x: x / length, y: y / length }
}

/** The shadow in a hollow: the edge on the side of the light throws it on the floor. Add it on top of the floor, and under what lies in the hollow. */
export function innerShadow(shape: Path | Node, options: InnerShadowOptions = {}): Node {
    const path = shapeOf('innerShadow', shape)
    const depth = check('innerShadow', 'depth', options.depth ?? 10, 1, 200, 'the depth of the hollow in stage pixels'), opacity = check('innerShadow', 'opacity', options.opacity ?? 0.6, 0, 1, 'a part')
    const { x, y } = side('innerShadow', options.from ?? 'top-left')
    const node = new Node(path)
    node.data['decoration'] = true
    objectName(node, 'inner shadow')
    node.rawOps = function (this: Node, m, alpha, ops, blend) {
        const own = this.get('blend'), how = own !== 'normal' ? own : blend ?? 'normal'
        push(ops, this, softShadow(path, Math.max(3, depth * 1.5), { dx: -x * depth, dy: -y * depth }), m, alpha * opacity, how)
        push(ops, this, softShadow(path, Math.max(2, depth * 0.4), { dx: -x * depth * 0.25, dy: -y * depth * 0.25 }), m, alpha * opacity * 0.6, how)
    }
    return node
}
