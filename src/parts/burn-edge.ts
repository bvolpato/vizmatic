/** A front of fire that eats paper, or the burn around letters of hot metal. */
import { definePart, type ShaderPart, type ShaderShape, type Value } from '../stage'
import { moving, type Moving, type Vec3 } from './options'
import { paperSkin } from './paper-skin'
import { glsl, groundOf, oneOf, share, SKIN_KEYS, within, type SkinOptions } from './skin'

export interface BurnEdgeOptions extends SkinOptions {
    /** How far the fire went, in meters. 0 is a front through the middle of the thing, and less is before it: a sheet that is 0.3 wide starts to burn at -0.15. With `from` it is how large the hole is, and with `mark` how far the burn goes past the letters. Defaults to 0. */
    gone?: Moving<number> | Value
    /** The way that a straight front goes. Defaults to [1, 0, 0], which is to the right. */
    way?: Vec3
    /** For a hole that grows: its middle. In place of `way`. */
    from?: Vec3
    /** For a brand: the letters of hot metal, such as `letters('HOT', { size: 0.1 })`. In place of `way`. */
    mark?: ShaderShape
    /** The plane of the letters: 'xy' for a sheet that lies, and 'xz' for one that stands and looks to -y. Defaults to 'xy'. */
    plane?: 'xy' | 'xz'
    /** How wide the brown is around the burn, in meters. Defaults to 0.03 times the size, and to 0.008 times the size for a brand. */
    wide?: number
    /** How bright the edge glows, from 0, which is out, to 1. Defaults to 1. */
    ember?: Moving<number> | Value
    /** What burns: a part of the kind skin. Defaults to paper. */
    skin?: ShaderPart
}

const KEYS: readonly (keyof BurnEdgeOptions)[] = [...SKIN_KEYS, 'gone', 'way', 'from', 'mark', 'plane', 'wide', 'ember', 'skin']
const isVec = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === 'number' && Number.isFinite(v))

/**
 * The edge of a fire on another skin: brown, then black char, and a line that glows. A thing cuts what is gone with
 * `max(sheet, -burn_front(p))`, from `skins: { burn: burnEdge({ gone: (t) => -0.15 + 0.03 * t }) }`. With `mark` it is a brand, on the side that the letters look to.
 */
export function burnEdge(options: BurnEdgeOptions = {}): ShaderPart {
    const ground = groundOf('burnEdge', options, KEYS), under = options.skin ?? paperSkin(options.size !== undefined ? { size: options.size } : {}), { way = [1, 0, 0], from, mark } = options
    if (!under || typeof under !== 'object' || under.kind !== 'skin') throw new Error(`burnEdge: skin is ${typeof under === 'function' ? 'a function' : JSON.stringify(under)?.slice(0, 60)}. Give a part of the kind skin, such as paperSkin()`)
    if ([options.way, from, mark].filter((one) => one !== undefined).length > 1) throw new Error('burnEdge: there is more than one of way, from and mark. Give one: the way of a front, the middle of a hole, or the letters of a brand')
    if (!isVec(way) || !(Math.hypot(...way) > 0)) throw new Error(`burnEdge: way is ${JSON.stringify(way)}. Give the way that the fire goes, such as [0, 0, 1]`)
    if (from !== undefined && !isVec(from)) throw new Error(`burnEdge: from is ${JSON.stringify(from)}. Give the middle of the hole, such as [0, 0, 0]`)
    if (mark !== undefined && (typeof mark !== 'object' || mark === null || mark.kind !== 'shape')) throw new Error(`burnEdge: mark is ${JSON.stringify(mark)?.slice(0, 40)}. Give letters, such as letters('HOT', { size: 0.1 })`)
    if (options.plane !== undefined && mark === undefined) throw new Error('burnEdge: plane is that of mark. Give a mark, or leave plane out')
    const plane = oneOf('burnEdge', 'plane', options.plane ?? 'xy', ['xy', 'xz']), wide = within('burnEdge', 'wide', options.wide ?? (mark ? 0.008 : 0.03) * (options.size ?? 1), 1e-6, 1e4), l = Math.hypot(...way), vec = (v: readonly number[]) => `vec3(${v.map(glsl).join(', ')})`
    return definePart({
        name: 'burnEdge', kind: 'skin', gives: ['front'], skins: { under },
        uniforms: { gone: moving('burnEdge', 'gone', options.gone ?? 0, -1e6, 1e6), ember: share('burnEdge', 'ember', options.ember ?? 1) },
        ...(mark ? { textures: { mark } } : {}),
        glsl: `${ground}
        const float WIDE = ${glsl(wide)};
        // How far the fire is from a place, before it wanders.
        float plain(vec3 p) { return ${mark ? `mark(p.${plane})` : from ? `distance(p, ${vec(from)})` : `dot(p, ${vec(way.map((v) => v / l))})`} - gone; }
        // Fire does not go straight: it has bays and tongues. Less than 0 is gone.
        float front(vec3 p) {
            vec3 r = p / SIZE + own();
            return plain(p) + WIDE * ${mark ? '(0.16 * tile(r * 26.0).x + 0.12 * tile(r * 120.0).x)' : '(0.95 * tile(r * 7.0).x + 0.42 * tile(r * 29.0).x + 0.14 * tile(r * 110.0).x)'};
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 r = p / SIZE + own(), flat_ = n;
            float w = pixelOn(n) * SIZE, d = front(p)${mark ? ` + WIDE * 9.0 * smoothstep(0.6, 0.2, ${plane === 'xy' ? 'n.z' : '-n.y'})` : ''};
            Surface s = under(p, n);
            if (d > WIDE * 6.0) return s;
            vec4 mid = tile(r * 70.0, pixelOn(n) * 70.0), hi = tile(r * 320.0, pixelOn(n) * 320.0);
            // Heat makes it tan, and then brown. It is not even, because paper is not.
            float k = d / WIDE + 0.30 * mid.x + 0.16 * hi.x, black = smoothstep(0.42, 0.20, k);
            s.color = mix(s.color, s.color * vec3(0.86, 0.69, 0.45), smoothstep(2.6, 0.7, k));
            s.color = mix(s.color, s.color * vec3(0.46, 0.27, 0.13), smoothstep(1.55, 0.62, k));
            s.color = mix(s.color, vec3(0.060, 0.027, 0.012) * (1.0 + 0.5 * mid.x), smoothstep(0.86, 0.38, k));
            // Char has a net of cracks and a skin of ash that is grey, and it shines a little.
            float net = smoothstep(0.07, 0.0, tile(r * 95.0 + 0.12 * hi.ywx, pixelOn(n) * 95.0).z), ash = smoothstep(0.05, 0.40, mid.y + 0.5 * hi.x) * smoothstep(0.16, -0.10, k);
            vec3 coal = mix(vec3(0.0075, 0.0068, 0.0064), vec3(0.060, 0.056, 0.053), 0.75 * ash) * (1.0 - 0.6 * net);
            s.color = mix(s.color, coal, black);
            s.rough = mix(s.rough, 0.62 + 0.2 * mid.x, black);
            s.metal *= 1.0 - black;
            n = normalize(mix(n, normalize(flat_ + BUMP * (0.28 * mid.ywx + 0.24 * hi.ywx)), black));
            // The line that eats: it is bright in places, and they move with the fire.
            float live = smoothstep(-0.10, 0.34, tile(vec3(r * 38.0) + vec3(0.0, 0.0, gone * 60.0 / SIZE)).x + 0.45 * tile(r * 170.0 + gone * 190.0 / SIZE).x), thin = 0.075 * WIDE, line_ = smoothstep(thin * (0.6 + 1.2 * live) + w, 0.0, abs(d - ${mark ? '0.10 * WIDE' : '0.2 * thin'} + 0.4 * thin * hi.x));
            float deep = smoothstep(0.30, 0.0, k) * net * live * ${mark ? '0.5' : '0.25'};
            s.glow = s.glow * (1.0 - black) + ember * (heat(1650.0) * 6.5 * line_ * live * live + heat(1250.0) * (0.55 * line_ + 1.1 * deep) * (0.35 + live));
            return s;
        }`,
    })
}
