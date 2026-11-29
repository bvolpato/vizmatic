/** The outline of letters and shapes as straight pieces, for a texture of distances. */
import type { Path } from './geometry'

interface Piece { ax: number; ay: number; bx: number; by: number; ring: number }

/**
 * The straight pieces of a path, four numbers each. The first `edges` of them are the edges of the shape, for the distance.
 * The strokes of a letter of some fonts are shapes that lie over each other, and the parts of them that are inside of the
 * shape are no edges. The other ones are all rings as they are, each one closed, for what is inside.
 */
export function outlineSegments(path: Path, to: (x: number, y: number) => readonly [number, number]): { segments: Float32Array; edges: number } {
    const rings = piecesOf(path, to), pieces = cutAtCrossings(rings), out: number[] = []
    const turns = windings(rings)
    for (const { ax, ay, bx, by } of pieces) {
        const dx = bx - ax, dy = by - ay, length = Math.hypot(dx, dy)
        if (length < 1e-12) continue
        const mx = (ax + bx) / 2, my = (ay + by) / 2, e = Math.min(length * 0.05, turns.fine), nx = -dy / length * e, ny = dx / length * e
        if ((turns.at(mx + nx, my + ny) !== 0) !== (turns.at(mx - nx, my - ny) !== 0)) out.push(ax, ay, bx, by)
    }
    const edges = out.length / 4
    for (const { ax, ay, bx, by } of rings) out.push(ax, ay, bx, by)
    return { segments: Float32Array.from(out), edges }
}

function piecesOf(path: Path, to: (x: number, y: number) => readonly [number, number]): Piece[] {
    const out: Piece[] = []
    path.forEach(({ p, straight }, ring) => {
        if (p.length < 8) return
        let [x, y] = to(p[0]!, p[1]!)
        const [x0, y0] = [x, y]
        const line = (nx: number, ny: number): void => {
            if (nx !== x || ny !== y) out.push({ ax: x, ay: y, bx: nx, by: ny, ring })
            x = nx
            y = ny
        }
        for (let o = 0; o + 7 < p.length; o += 6) {
            // A curve that is nearly a line needs no more pieces.
            const bend = straight ? 0 : Math.abs(p[o]! - 2 * p[o + 2]! + p[o + 4]!) + Math.abs(p[o + 1]! - 2 * p[o + 3]! + p[o + 5]!) + Math.abs(p[o + 2]! - 2 * p[o + 4]! + p[o + 6]!) + Math.abs(p[o + 3]! - 2 * p[o + 5]! + p[o + 7]!)
            const count = bend < 1e-6 ? 1 : 10
            for (let k = 1; k <= count; k++) {
                const t = k / count, q = 1 - t, a = q * q * q, b = 3 * q * q * t, c = 3 * q * t * t, d = t * t * t
                line(...to(a * p[o]! + b * p[o + 2]! + c * p[o + 4]! + d * p[o + 6]!, a * p[o + 1]! + b * p[o + 3]! + c * p[o + 5]! + d * p[o + 7]!))
            }
        }
        line(x0, y0)
    })
    return out
}

/** Cut each piece where a piece of another ring, or a far piece of its own ring, crosses it. */
function cutAtCrossings(pieces: readonly Piece[]): Piece[] {
    const order = pieces.map((piece, index) => ({ piece, index, left: Math.min(piece.ax, piece.bx), right: Math.max(piece.ax, piece.bx) })).sort((a, b) => a.left - b.left)
    const cuts = new Map<number, number[]>()
    const cut = (index: number, t: number) => { if (t > 1e-6 && t < 1 - 1e-6) (cuts.get(index) ?? cuts.set(index, []).get(index)!).push(t) }
    for (let i = 0; i < order.length; i++) {
        const { piece: p, index, right } = order[i]!, px = p.bx - p.ax, py = p.by - p.ay
        for (let j = i + 1; j < order.length && order[j]!.left <= right; j++) {
            const { piece: q, index: other } = order[j]!
            if (Math.max(p.ay, p.by) < Math.min(q.ay, q.by) || Math.max(q.ay, q.by) < Math.min(p.ay, p.by)) continue
            const qx = q.bx - q.ax, qy = q.by - q.ay, across = px * qy - py * qx, long = px * px + py * py, wide = qx * qx + qy * qy
            // A corner of one piece on the other, also where the two are on one line.
            for (const [x, y] of [[q.ax, q.ay], [q.bx, q.by]] as const) {
                const t = ((x - p.ax) * px + (y - p.ay) * py) / long
                if (Math.hypot(p.ax + px * t - x, p.ay + py * t - y) < 1e-7) cut(index, t)
            }
            for (const [x, y] of [[p.ax, p.ay], [p.bx, p.by]] as const) {
                const t = ((x - q.ax) * qx + (y - q.ay) * qy) / wide
                if (Math.hypot(q.ax + qx * t - x, q.ay + qy * t - y) < 1e-7) cut(other, t)
            }
            if (across * across < 1e-18 * long * wide) continue
            const s = ((q.ax - p.ax) * qy - (q.ay - p.ay) * qx) / across, t = ((q.ax - p.ax) * py - (q.ay - p.ay) * px) / across
            if (s < 0 || s > 1 || t < 0 || t > 1) continue
            cut(index, s)
            cut(other, t)
        }
    }
    return pieces.flatMap((p, index) => {
        const at = cuts.get(index)
        if (!at) return [p]
        const places = [0, ...at.sort((a, b) => a - b), 1]
        return places.slice(1).map((to, k) => ({ ...p, ax: p.ax + (p.bx - p.ax) * places[k]!, ay: p.ay + (p.by - p.ay) * places[k]!, bx: p.ax + (p.bx - p.ax) * to, by: p.ay + (p.by - p.ay) * to }))
    })
}

/** How many times the outlines turn around a place. Rows of pieces make each question short. */
function windings(pieces: readonly Piece[]): { at(x: number, y: number): number; fine: number } {
    let top = Infinity, bottom = -Infinity, wide = 0
    for (const { ax, ay, by } of pieces) {
        top = Math.min(top, ay, by)
        bottom = Math.max(bottom, ay, by)
        wide = Math.max(wide, Math.abs(ax))
    }
    const count = 64, step = (bottom - top) / count || 1, rows: Piece[][] = Array.from({ length: count }, () => [])
    const row = (y: number) => Math.max(0, Math.min(count - 1, Math.floor((y - top) / step)))
    for (const piece of pieces) for (let r = row(Math.min(piece.ay, piece.by)); r <= row(Math.max(piece.ay, piece.by)); r++) rows[r]!.push(piece)
    return {
        fine: Math.max(bottom - top, wide) * 1e-4,
        at(x, y) {
            let turns = 0
            for (const { ax, ay, bx, by } of rows[row(y)]!) {
                const side = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
                if (ay <= y) { if (by > y && side > 0) turns++ } else if (by <= y && side < 0) turns--
            }
            return turns
        },
    }
}
