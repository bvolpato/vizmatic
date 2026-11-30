/** Metal that glows: from cold over red and orange to white, with scale that cracks. */
import { definePart, type ShaderPart, type Value } from '../stage'
import { metalSkin } from './metal-skin'
import type { Moving } from './options'
import { glsl, groundOf, share, SKIN_KEYS, within, type SkinOptions } from './skin'

export interface HotMetalOptions extends SkinOptions {
    /** How hot it is, from 0, which is cold, to 1, which is white. 0.3 is dark red, and 0.6 is orange. What moves past an end stays there. Defaults to 0.65. */
    heat?: Moving<number> | Value
    /** How much scale lies on it, the dark crust that a hot metal gets in the air, from 0 to 1. Defaults to 0.5. */
    crust?: number
    /** The metal when it is cold: a part of the kind skin. Defaults to iron. */
    skin?: ShaderPart
}

const KEYS: readonly (keyof HotMetalOptions)[] = [...SKIN_KEYS, 'heat', 'crust', 'skin']

/**
 * Metal at a heat, over the skin of the metal when it is cold: `skin: hotMetal({ heat: (t) => 1 - t / 10, skin: metalSkin({ kind: 'bronze' }) })`
 * cools in 10 seconds. `hot_glowing(heat)` of `skins: { hot: hotMetal() }` is the light of a heat.
 */
export function hotMetal(options: HotMetalOptions = {}): ShaderPart {
    const ground = groundOf('hotMetal', options, KEYS), cold = options.skin ?? metalSkin({ kind: 'iron', age: 0.25, ...(options.size !== undefined ? { size: options.size } : {}) })
    if (!cold || typeof cold !== 'object' || cold.kind !== 'skin') throw new Error(`hotMetal: skin is ${typeof cold === 'function' ? 'a function' : JSON.stringify(cold)?.slice(0, 60)}. Give a part of the kind skin, such as metalSkin({ kind: 'bronze' })`)
    return definePart({
        name: 'hotMetal', kind: 'skin', gives: ['glowing', 'heatAt'], skins: { cold },
        uniforms: { heat_: share('hotMetal', 'heat', options.heat ?? 0.65) },
        glsl: `${ground}
        const float CRUST = ${glsl(within('hotMetal', 'crust', options.crust ?? 0.5, 0, 1))};
        // Metal that is cold has no light of its own. White heat is 1.
        vec3 glowing(float h) { return h < 0.02 ? vec3(0.0) : heat(830.0 + 1200.0 * h) * (0.018 + 4.6 * h * h * h) * smoothstep(0.02, 0.2, h); }
        // x: how hot a place is, y: how much scale lies there.
        vec2 heatOf(vec3 r, float w) {
            vec4 lo = tile(r * 4.5, w * 4.5), mid = tile(r * 15.0, w * 15.0), hi = tile(r * 62.0, w * 62.0), tiny = tile(r * 240.0, w * 240.0);
            // Skins of scale with torn edges grow while it cools. The edge of a skin is bright, and it has cracks.
            float k = 1.10 * mid.x + 0.55 * lo.y + 0.35 * hi.x + 0.10 * tiny.x + 1.5 * (CRUST - 0.5) + 0.75 * (0.62 - heat_), skin_ = past(-0.035, 0.035, k, 0.05, w) * smoothstep(0.0, 0.05, CRUST), tear = smoothstep(0.075, 0.0, abs(k + 0.045)) * smoothstep(0.0, 0.05, CRUST) * seen_(0.012, w);
            float net = tile(r * 21.0 + 0.12 * hi.ywx + 0.05 * tiny.ywx, w * 21.0).z, crack = smoothstep(0.040 + 10.0 * w, 0.002, net) * smoothstep(-0.10, 0.40, mid.y + 0.6 * lo.x);
            float t = heat_ * (0.98 + 0.50 * lo.x + 0.26 * mid.x + 0.16 * hi.x + 0.16 * smoothstep(0.0, 0.40, lo.x + 0.5 * mid.y) - 0.20 * past(-0.36, -0.06, k, 0.05, w) * smoothstep(0.0, 0.05, CRUST));
            t += heat_ * 0.24 * tear * smoothstep(-0.15, 0.35, mid.y + 0.5 * hi.x);
            return vec2(mix(t, heat_ * (0.25 + 0.20 * hi.x + 0.16 * lo.x + 0.66 * crack * (0.75 + 0.5 * hi.y)), skin_), skin_ * (1.0 - 0.6 * crack));
        }
        float heatAt(vec3 p) { return heatOf(p / SIZE + own(), 0.0).x; }
        Surface skin(vec3 p, float id, inout vec3 n) {
            vec3 flat_ = n, r = p / SIZE + own();
            float w = pixelOn(n), on = smoothstep(0.03, 0.22, heat_);
            Surface s = cold(p, n);
            if (heat_ < 0.004) return s;
            vec2 h = heatOf(r, w);
            vec4 mid = tile(r * 40.0, w * 40.0), hi = tile(r * 150.0, w * 150.0);
            // Scale is dark, and thick enough to have a relief. Where the metal is bright with heat, its own light is all that one sees.
            vec3 flake = mix(vec3(0.026, 0.024, 0.024), vec3(0.095, 0.083, 0.076), smoothstep(-0.35, 0.40, mid.x + 0.6 * hi.x));
            s.color = mix(s.color, mix(vec3(0.16, 0.10, 0.07), flake, h.y), on);
            s.rough = mix(s.rough, mix(0.62, 0.70 - 0.18 * mid.x, h.y), on);
            s.metal = mix(s.metal, 0.35 * h.y, on);
            n = normalize(mix(n, normalize(flat_ + BUMP * h.y * (0.30 * mid.ywx * seen_(0.012, w) + 0.30 * hi.ywx * seen_(0.0035, w))), on));
            s.glow += glowing(clamp(h.x, 0.0, 1.0)) * (0.90 + 0.25 * hi.x * seen_(0.0035, w));
            return s;
        }`,
    })
}
