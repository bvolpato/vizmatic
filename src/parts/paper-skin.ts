/** Paper that was made of rags: fibers, specks, and a tooth that the light rakes. */
import { definePart, type ShaderPart } from '../stage'
import { colorOf, glsl, groundOf, SKIN_KEYS, within, type SkinOptions } from './skin'

export interface PaperSkinOptions extends SkinOptions {
    /** The color of the paper. Defaults to '#e9dfca'. */
    color?: string
    /** How old it is, from 0, which is new, to 1: it gets yellow, and brown spots grow. Defaults to 0.25. */
    age?: number
    /** How much of its fibers one sees, from 0, which is smooth, to 1. Defaults to 0.5. */
    fibers?: number
}

const KEYS: readonly (keyof PaperSkinOptions)[] = [...SKIN_KEYS, 'color', 'age', 'fibers']

/** Paper for a sheet, a card, a book or a box: `skin: paperSkin({ color: '#b8946a' })` is brown paper. It has no side, so a sheet can curl. */
export function paperSkin(options: PaperSkinOptions = {}): ShaderPart {
    const ground = groundOf('paperSkin', options, KEYS)
    return definePart({
        name: 'paperSkin', kind: 'skin', uniforms: { tint: colorOf('paperSkin', 'color', options.color ?? '#e9dfca') },
        glsl: `${ground}
        const float AGE = ${glsl(within('paperSkin', 'age', options.age ?? 0.25, 0, 1))}, FIBERS = ${glsl(within('paperSkin', 'fibers', options.fibers ?? 0.5, 0, 1))};
        // A hair of the rags: a line that bends, and that is there only here and there.
        float hair(vec3 s, float w, float scale) {
            float v = tile(s * scale, w * scale).y, on = smoothstep(0.12, 0.42, tile(s * scale * 0.31 + 5.0).y);
            return smoothstep(0.050 + 2.0 * w * scale, 0.0, abs(v)) * on;
        }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 q = p / SIZE, o = own(), r = q + o;
            float w = pixelOn(n);
            vec4 big = tile(r * 3.1, w * 3.1), cloud = tile(r * 34.0, w * 34.0), floc = tile(r * 190.0, w * 190.0), tooth = tile(r * 900.0, w * 900.0), fine_ = tile(r * 2300.0, w * 2300.0);
            vec3 s = r + 0.0009 * cloud.ywx;
            float dark = hair(s, w, 78.0) * seen_(0.0009, w), pale = hair(s.zxy + 3.0, w, 120.0) * seen_(0.0007, w), red = hair(s.yzx + 9.0, w, 52.0) * step(0.35, cloud.y) * seen_(0.0009, w);
            vec3 c = tint * (1.0 + 0.07 * big.x + 0.11 * cloud.x + 0.12 * floc.x + 0.12 * tooth.x * seen_(0.002, w) + 0.08 * fine_.x * seen_(0.0006, w));
            c *= 1.0 - FIBERS * (0.26 * dark - 0.12 * pale);
            c = mix(c, c * vec3(0.80, 0.62, 0.55), 0.4 * FIBERS * red);
            // Specks of what was in the vat.
            float speck = smoothstep(0.44, 0.50, tile(r * 60.0, w * 60.0).z) * step(0.12, big.y + 0.4 * cloud.y) * seen_(0.0012, w);
            c *= 1.0 - 0.55 * speck * FIBERS;
            // Years: yellow, with brown spots, and darker where hands were.
            c *= mix(vec3(1.0), vec3(0.86, 0.71, 0.46) * (1.0 + 0.16 * big.y), 0.75 * AGE);
            float fox = smoothstep(0.30, 0.47, tile(r * 13.0 + 0.05 * cloud.ywx, w * 13.0).z + 0.10 * floc.x) * smoothstep(0.05, 0.45, big.x + 0.5 * big.y);
            c = mix(c, c * vec3(0.78, 0.58, 0.36), clamp(1.3 * AGE * fox, 0.0, 0.8));
            // The felt of the maker left a slow wave, and the fibers are a tooth.
            vec3 bump = 0.026 * big.ywx + 0.050 * cloud.ywx * seen_(0.012, w) + 0.120 * floc.ywx * seen_(0.0025, w) + 0.260 * tooth.ywx * seen_(0.0007, w) + 0.160 * fine_.ywx * seen_(0.0003, w) + 0.09 * vec3(dark - pale, pale - red, red - dark) * FIBERS;
            n = normalize(n + bump * BUMP);
            return surface(c, 0.90 - 0.04 * floc.x);
        }`,
    })
}
