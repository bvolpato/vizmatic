/** What a lens does with a flash: a glow, a veil, and thin flares. */
import { definePart, type ShaderPart } from '../stage'
import { airOf, atTimes, lightsOf, pairsOf, placesIn, rnd, type Place, type Size } from './grains'
import { known, within } from './options'

export interface LensBurstOptions {
    /** Where the light flashes: a point, or up to 12 points, in front of a thing and not in it. Defaults to 0, 0, 0.2, and to the middle of the stage. */
    from?: Place | readonly Place[]
    /** When, in seconds of the film. A list is one for each point, or many flashes of one point. Defaults to 0. */
    at?: number | readonly number[]
    /** How many seconds it takes to go out. Defaults to 0.8. */
    life?: number
    /** How large it is, as a factor. 1 has a glow of about 60 pixels of the stage. Defaults to 1. */
    size?: number
    /** How bright it is, as a factor. Defaults to 1. */
    strength?: number
    /** The color, or a color for each point. Defaults to a warm white. */
    colors?: string | readonly string[]
    /** How long the thin flares are, as a factor. 0 is none. Defaults to 1. */
    flare?: number
    /** Other turns of the flares. */
    seed?: number
}

const NAMES: readonly (keyof LensBurstOptions)[] = ['from', 'at', 'life', 'size', 'strength', 'colors', 'flare', 'seed']
/** The flashes of one part. */
const MOST = 12

/**
 * What a lens does with a flash: `lensBurst({ from: [0.4, 0, 0.3], at: 2 })`. It has no disc: a hot core, a glow that is as wide for a small light as for a large
 * one, a veil, and thin flares. A thing before it hides it.
 */
export function lensBurst(options: LensBurstOptions = {}): ShaderPart {
    return make(options, null)
}

function make(options: LensBurstOptions, stage: Size | null): ShaderPart {
    known('lensBurst', options, NAMES)
    const { seed = 1 } = options, flashes = pairsOf('lensBurst', placesIn('lensBurst', 'from', options.from ?? (stage ? [0, 0] : [0, 0, 0.2])), atTimes('lensBurst', options.at ?? 0)), colors = lightsOf('lensBurst', 'colors', options.colors ?? '#ffdca8')
    if (flashes.length > MOST) throw new Error(`lensBurst: there are ${flashes.length} flashes, and ${MOST} are the most of one part. Give a second part for the other ones`)
    const life = within('lensBurst', 'life', options.life ?? 0.8, 0.02, 100), size = within('lensBurst', 'size', options.size ?? 1, 0.02, 50), strength = within('lensBurst', 'strength', options.strength ?? 1, 0, 50), flare = within('lensBurst', 'flare', options.flare ?? 1, 0, 20)
    /** The light of a flash at a time: up at once, and then out. */
    const light = (age: number): number => (!(age >= 0) || age >= life ? 0 : strength * Math.min(1, (age + 0.012) / 0.03) * Math.max(0, Math.exp(-5.2 * age / life) - 0.0056))
    return definePart(airOf({
        name: 'lensBurst', kind: 'air',
        uniforms: { flash: (t) => flashes.map(({ at, time }) => [...at, Math.max(0, light(t - time))]), hue: flashes.map((_, i) => [...colors[i % colors.length]!, 6.2832 * rnd(seed, i, 1)]), wide: size, flare },
        glsl: `
        vec4 through(Ray r, float t) {
            vec3 sum = vec3(0.0);
            for (int i = 0; i < flashCount; i++) {
                vec4 f = flash[i], h = hue[i];
                if (f.w <= 0.0) continue;
                vec3 to = f.xyz - r.origin;
                float far = length(to);
                if (dot(to, r.direction) < 0.0) continue;
                // Where it is on the picture, in pixels of the stage.
                vec2 d = (spot(r.origin + r.direction * far) - spot(f.xyz)) / wide;
                float e = length(d), reach = 900.0 * (1.0 + flare);
                if (e > reach) continue;
                float glow = 9.0 * exp(-e * e / 60.0) + 2.4 * exp(-e / 9.0) + 0.62 * exp(-e / 30.0) + 0.20 * exp(-e / 76.0) + 0.040 * exp(-e / 260.0), thin = 0.0;
                for (int k = 0; k < 3; k++) {
                    float a = k == 0 ? 0.05 * sin(h.w) : h.w * 0.16 + 1.05 * float(k), c = cos(a), s = sin(a);
                    vec2 u = vec2(d.x * c + d.y * s, d.y * c - d.x * s);
                    float l = flare * (k == 0 ? 330.0 : 120.0) + 1e-3;
                    thin += (k == 0 ? 0.85 : 0.40) * exp(-abs(u.x) * 2.2 / l) * exp(-u.y * u.y / (1.6 + 0.00012 * u.x * u.x)) * step(1e-3, flare);
                }
                vec3 give = h.rgb * f.w * (2.2 * glow + 1.6 * thin) * smoothstep(reach, 0.6 * reach, e) + vec3(f.w * 3.0 * exp(-e * e / 110.0));
                // What a thing hides is not there. Only where one would see it, because that costs the most.
                float most_ = max(give.r, max(give.g, give.b));
                if (most_ > 0.006) sum += give * (1.0 - 0.006 / most_)${stage ? '' : ' * open(r.origin, to / far, far * 0.999, 0.002)'};
            }
            return vec4(sum, 1.0);
        }`,
    }, (all) => make(options, all)))
}
