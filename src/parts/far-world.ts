/** A far world that is pictures: each was drawn one time, for each light of the film, and stands in layers behind what is near. */
import { definePart, film, HOURS, hours, image, Node, numbers, picture, shader, type FilmDefinition, type HourName, type Hours, type ShaderOptions, type ShaderPart } from '../stage'
import { landscape, type Landscape, type LandscapeOptions } from './landscape'
import { colorOf, fromHours, glsl, hoursOf, isVec, known, oneOf, within, type Moving, type Vec3 } from './options'

/** A picture: the path of a file, or a drawing of the stage, such as an image(). */
export type FarPicture = string | URL | Node
export interface FarLayer {
    /** How far back it stands: its y. */
    at: number
    /** One picture for all hours, or one for each name of the hours: { night: 'plates/town-night.png', day: 'plates/town-day.png' }. */
    pictures: FarPicture | Readonly<Record<string, FarPicture>>
}
export interface FarWorldOptions {
    /** The layers, in any order. Two or three, some tens of meters from each other, show how deep the world is when the camera moves. Without them, there is ground and sky. */
    layers?: readonly FarLayer[]
    /** The light: hours() of the film, or the name of one hour. The pictures go over into each other as the hours do. Defaults to 'day'. */
    light?: HourName | Hours
    /** A world that the pictures are behind, such as stillWater(): they are also in its mirror. Defaults to a ground in haze under the sky of the hour. */
    world?: ShaderPart
    /** Where the camera of the pictures was. It looked along y, with no tilt. A film can look up to 50 degrees to the sides: from there on, the pictures go over into the haze. Defaults to [0, -8, 1.6]. */
    eye?: Vec3
    /** How long its lens was. Defaults to 1680. */
    lens?: number
    /** How far under the middle of its frame the horizon is, in stage pixels: the y of the center of its camera. A picture needs little under the horizon. Defaults to 0. */
    horizon?: number
    /** The size of its frame. Defaults to [1920, 1080]. */
    size?: readonly [width: number, height: number]
    /** How much light white in a picture is, as in farWorld.plate. Defaults to 2.4. */
    bright?: number
    /** What is beside a picture: the same one in a mirror, or nothing. Defaults to 'mirror'. */
    sides?: 'mirror' | 'end'
    /** How much light the sky behind a thing gives its edges, so that it is seen before a dark world. Defaults to 1. */
    rim?: number
    /** How much water breaks the pictures in its mirror, from 0 to 2. Defaults to 1. */
    ripple?: number
    /** How wide the texture of a picture is. Defaults to 2880. */
    texels?: number
    /** The color of the ground, with no other world. A function gets the time, for snow that comes. */
    ground?: Moving<string>
    /** What messages and films call it, with no other world. Defaults to 'farWorld'. */
    name?: string
}

const KEYS: readonly (keyof FarWorldOptions)[] = ['layers', 'light', 'world', 'eye', 'lens', 'horizon', 'size', 'bright', 'sides', 'ripple', 'rim', 'texels', 'ground', 'name']
const MOST = 5
const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 70) ?? String(value))
const isPicture = (value: unknown): value is FarPicture => typeof value === 'string' || value instanceof URL || value instanceof Node

/** The path of a file from its URL, also of a drive or of a server. A picture of the web or of data is its URL. */
export function pathOf(url: URL): string {
    if (['http:', 'https:', 'data:'].includes(url.protocol)) return url.href
    if (url.protocol !== 'file:') throw new Error(`farWorld: a picture is ${url.href.slice(0, 60)}. Give a path, or a URL that begins with file:, https:, http: or data:`)
    const path = decodeURIComponent(url.pathname)
    return url.host ? `//${url.host}${path}` : path.replace(/^\/([A-Za-z]:)/, '$1')
}

/** Ground in haze, under the sky of the hour. */
function ground(name: string, color: Moving<string>, by: Hours): ShaderPart {
    const { toSun, sun, sky, low, fog, lamps } = by.uniforms
    return {
        name, kind: 'world', soft: 0.012, reach: 0.4,
        uniforms: { sunWay: toSun, sunLight: sun, skyLight: sky, lowLight: low, haze: fog, dark: lamps, dust: color },
        glsl: `
        vec3 toSun(vec3 p) { return sunWay; }
        vec3 sun(vec3 p) { return sunLight * smoothstep(-0.02, 0.06, sunWay.z); }
        vec3 fill(vec3 p, vec3 n) { return mix(lowLight * 0.5 * mix(vec3(1.0), dust * 1.6, 0.6), skyLight * 0.75 + lowLight * 0.25, 0.5 + 0.5 * n.z); }
        // The sky: its own color above, pale at the horizon, and bright around the sun.
        vec3 skyOf(vec3 d, float rough) {
            float c = max(dot(d, sunWay), 0.0), up = max(d.z, 0.0), wide_ = 1.0 + 6.0 * rough;
            vec3 l = mix(lowLight, skyLight, pow(up, 0.5) / (pow(up, 0.5) + 0.16));
            l += sunLight * (0.10 * pow(c, 5.0 / wide_) + 0.16 * pow(c, 60.0 / wide_)) * (0.4 + 0.3 * haze) / wide_;
            return l + sunLight * 7.0 * smoothstep(0.99988, 0.99996, c) * step(rough, 0.05);
        }
        vec3 env(vec3 p, vec3 d, float rough) {
            vec3 l = skyOf(normalize(vec3(d.xy, abs(d.z))), rough);
            if (d.z > 0.0 && rough < 0.05 && dark > 0.3 && skyLight.b < 0.15) l += stars(d, smoothstep(0.15, 0.05, skyLight.b)) * 0.5 * smoothstep(0.02, 0.2, d.z);
            float under = smoothstep(0.4 * rough, -0.4 * rough - 0.002, d.z);
            return mix(l, dust * (fill(p, vec3(0.0, 0.0, 1.0)) + sunLight * max(sunWay.z, 0.0)) * 0.9, under);
        }
        float meet(Ray r) { return r.direction.z < -1e-5 && r.origin.z > 0.0 ? -r.origin.z / r.direction.z : -1.0; }
        Surface skin(vec3 p, float t, inout vec3 n) {
            float wide_ = footprint(t) / max(abs(dot(n, toEye)), 0.06);
            vec4 big = tile(vec3(p.xy * 0.13, 1.0), wide_ * 0.13), mid = tile(vec3(p.xy * 1.1, 3.0), wide_ * 1.1), small = tile(vec3(p.xy * 9.0, 5.0), wide_ * 9.0);
            n = normalize(n + vec3(0.05 * mid.yw + 0.10 * small.yw * fine(t, 0.05), 0.0));
            return surface(dust * (1.0 + 0.16 * big.x + 0.14 * mid.x + 0.16 * small.x), 0.95);
        }
        vec4 air(Ray r, float t) {
            float k = 1.0 - exp(-haze * 0.014 * max(t - 2.0, 0.0));
            return vec4(skyOf(normalize(vec3(r.direction.xy, 0.0)), 0.3) * k, 1.0 - k);
        }`,
    }
}

/**
 * A far world of pictures, which cost next to nothing: `farWorld({ light: day, layers: [{ at: 40, pictures: { night: 'plates/hills-night.png', day: 'plates/hills-day.png' } }, { at: 18, pictures: ... }] })`.
 * `renderPlates` of vizmatic/stage/export draws them one time, from `farWorld.plate`. Each layer is as far as it says, so that the layers move against each other with the camera.
 */
export function farWorld(options: FarWorldOptions = {}): ShaderPart {
    known('farWorld', options, KEYS)
    const { layers = [], world, eye = [0, -8, 1.6], size = [1920, 1080] } = options, given = options.light ?? 'day'
    const by = hoursOf('farWorld', given) ?? hours([[0, oneOf('farWorld', 'light', given as HourName, Object.keys(HOURS) as HourName[])]])
    if (!isVec(eye)) throw new Error(`farWorld: eye is ${said(eye)}. Give where the camera of the pictures was, such as [0, -8, 1.6]`)
    if (!Array.isArray(size) || size.length !== 2) throw new Error(`farWorld: size is ${said(size)}. Give the frame of the pictures, such as [1920, 1080]`)
    size.forEach((v) => within('farWorld', 'size', v, 1, 16384))
    const ripple = within('farWorld', 'ripple', options.ripple ?? 1, 0, 2), rim = within('farWorld', 'rim', options.rim ?? 1, 0, 10), lens = within('farWorld', 'lens', options.lens ?? 1680, 1, 1e6), horizon = within('farWorld', 'horizon', options.horizon ?? 0, -8192, 8192), bright = within('farWorld', 'bright', options.bright ?? 2.4, 0.01, 1000), texels = within('farWorld', 'texels', options.texels ?? 2880, 16, 8192), sides = oneOf('farWorld', 'sides', options.sides ?? 'mirror', ['mirror', 'end'])
    const soil = options.ground, color = typeof soil === 'function' ? (time: number) => colorOf('farWorld', `ground at ${time.toFixed(2)} s`, soil(time)) : soil === undefined ? '#5c574d' : colorOf('farWorld', 'ground', soil)
    for (const key of ['ground', 'name'] as const) if (world && options[key] !== undefined) throw new Error(`farWorld: there is a world, and a ${key}. Give ${key === 'ground' ? 'the color to that world' : 'the name to that world'}`)
    if (world !== undefined && world?.kind !== 'world') throw new Error(`farWorld: world is ${world?.kind ? `${world.name}, a ${world.kind}` : said(world)}. Give a world, such as stillWater()`)
    if (!Array.isArray(layers)) throw new Error(`farWorld: layers is ${said(layers)}. Give a list, such as [{ at: 40, pictures: 'plates/hills.png' }]`)
    // ── The pictures: each layer has that of the hour that goes and that of the hour that comes, so that a film can have any number of hours ──
    const textures: Record<string, unknown> = {}, names = [...new Set(by.names)], whole = new Map<FarPicture, ReturnType<typeof picture>>()
    let kept: { u: number; made: ReturnType<typeof numbers> } | null = null
    const turn = (time: number) => { const { from, to, u } = by.mix(time), v = from === to ? 0 : u; return kept?.u === v ? kept.made : (kept = { u: v, made: numbers([v], { size: [1, 1] }) }).made }
    /** A picture in the frame of its camera, which is the box of the texture, also where a drawing is smaller. */
    const framed = (src: FarPicture) => {
        const before = whole.get(src)
        if (before) return before
        const path = src instanceof URL ? pathOf(src) : src, frame = new Node()
        frame.add(typeof path === 'string' ? image(path, { width: size[0], height: size[1] }) : path)
        frame.layoutBox = [-size[0] / 2, -size[1] / 2, size[0] / 2, size[1] / 2]
        const made = picture(frame, { texels })
        whole.set(src, made)
        return made
    }
    const list = layers.map((layer, k) => {
        const where = `farWorld: layer ${k}`
        if (!layer || typeof layer !== 'object') throw new Error(`${where} is ${said(layer)}. Give { at: 40, pictures: 'plates/hills.png' }`)
        for (const key of Object.keys(layer)) if (key !== 'at' && key !== 'pictures') throw new Error(`${where} has no ${key}. A layer has at and pictures`)
        if (!Number.isFinite(layer.at) || !(layer.at > eye[1])) throw new Error(`${where}: at is ${typeof layer.at === 'number' ? String(layer.at) : said(layer.at)}. Give how far back it stands, more than ${eye[1]}, which is the y of the eye`)
        const { pictures } = layer, one = isPicture(pictures), named = one ? { all: pictures as FarPicture } : pictures as Readonly<Record<string, FarPicture>>
        if (!named || typeof named !== 'object') throw new Error(`${where}: pictures is ${said(pictures)}. Give the path of a picture, or one for each hour: { night: 'plates/night.png' }`)
        if (!one) {
            const none = names.find((name) => !Object.hasOwn(named, name)), more = Object.keys(named).find((name) => !names.includes(name))
            if (none !== undefined) throw new Error(`${where} has no picture for ${said(none)}. The hours of the film are ${names.join(', ')}: give a picture for each`)
            if (more !== undefined) throw new Error(`${where} has a picture for ${said(more)}, which is no hour of the film. They are ${names.join(', ')}`)
        }
        for (const [name, src] of Object.entries(named)) if (!isPicture(src)) throw new Error(`${where}: the picture for ${name} is ${said(src)}. Give the path of a file, or a drawing`)
        const id = `pic${k}`, of = (n: number) => framed(named[by.names[n]!]!)
        if (one || names.length === 1) { textures[id] = framed(one ? named.all! : named[names[0]!]!); return { at: layer.at, read: `textureGrad(${id}, u, gx, gy)` } }
        textures[id] = (time: number) => of(by.mix(time).from)
        textures[`${id}To`] = (time: number) => of(by.mix(time).to)
        const read = `(farTurn <= 0.0 ? textureGrad(${id}, u, gx, gy) : mix(textureGrad(${id}, u, gx, gy), textureGrad(${id}To, u, gx, gy), farTurn))`
        return { at: layer.at, read }
    }).sort((a, b) => b.at - a.at)
    // A picture of the sky is behind the sun, which is drawn in each frame: a picture cannot hold its light.
    const skies = list.filter(({ at }) => at > 1000).length
    const wets = ripple > 0 && /\bvec3\s+ground\s*\(/.test(world?.glsl ?? '')
    if (layers.length > MOST) throw new Error(`farWorld: there are ${layers.length} layers, and it has room for ${MOST}. Two or three show how deep a world is`)
    if (names.length > 1) textures.turn = turn
    const base = world ?? ground(options.name ?? 'farWorld', color, by), airy = /\bvec4\s+air\s*\(/.test(base.glsl)
    if (/OfWorld\b|\bfarLight\b/.test(base.glsl)) throw new Error(`farWorld: ${base.name} already has pictures behind it. Give all layers to one farWorld`)
    const text = ['env', 'fill', 'sun', ...(airy ? ['air'] : [])].reduce((glsl_, name) => glsl_.replace(new RegExp(`\\b${name}\\b(?=\\s*\\()`, 'g'), `${name}OfWorld`), base.glsl)
    return definePart({
        ...base, uniforms: { ...base.uniforms, rimLight: fromHours(by, (h) => [...h.low.map((v, i) => (0.55 * v + 0.45 * h.sky[i]!) * rim * (0.3 + 12 * h.lamps)), 1 + (h.toSun[1] > 0 ? 0.22 * rim * h.lamps / (0.32 * (0.2126 * h.sun[0] + 0.7152 * h.sun[1] + 0.0722 * h.sun[2]) + 0.002) : 0)] as unknown as Vec3), ...(skies > 0 ? { farSun: by.uniforms.toSun, farSunLight: by.uniforms.sun } : {}) }, textures: { ...base.textures, ...textures as ShaderPart['textures'] }, gives: [...base.gives ?? [], 'over'],
        glsl: `
${skies > 0 ? `        // The sun over a picture of the sky: a disc with a glow. A mirror sees it wide, as water that is not flat does.
        float mirror_ = 0.0;
        vec3 sunIn(vec3 d) { float q = (1.0 - max(dot(d, farSun), 0.0)) * 1e4; return farSunLight * (mirror_ > 0.5 ? 1.5 * exp(-0.05 * q) : 9.0 * smoothstep(0.125, 0.085, q) + 0.9 * exp(-0.9 * q) + 0.2 * exp(-0.05 * q)); }
        // What is behind the pictures shows to the sides. It has the haze around the sun, and not a disc of its own.
        vec3 besideSun(vec3 d) {
            vec2 across = normalize(vec2(farSun.y, -farSun.x) + vec2(1e-6, 0.0));
            float s = dot(d.xy, across), by = 0.0016 * smoothstep(0.90, 0.97, dot(d, farSun)) * smoothstep(0.0, 0.06, farSun.y);
            return normalize(vec3(d.xy + across * ((s < 0.0 ? -1.0 : 1.0) * sqrt(s * s + by) - s), d.z));
        }
` : ''}        // The layers on a ray, from far to near, over what is behind them.
        const vec2 FRAME = vec2(${glsl(size[0])}, ${glsl(size[1])});
        vec3 over(Ray r, float far, vec3 c);
        vec4 farLight(Ray r, float far) {
            vec4 sum = vec4(0.0), a;
            float t, k;
${names.length > 1 ? '            float farTurn = texelFetch(turn, ivec2(0), 0).r;\n' : ''}            vec2 u;
${list.map(({ at, read }, i) => `            t = (${glsl(at)} - r.origin.y) / r.direction.y;
            if (t > 0.0 && t < far) {
                k = ${glsl(lens / (at - eye[1]))};
                u = (r.origin.xz + r.direction.xz * t - vec2(${glsl(eye[0])}, ${glsl(eye[2])})) * k;
${sides === 'mirror' ? `                u.x = abs(mod(u.x + ${glsl(size[0] * 1.5)}, ${glsl(size[0] * 2)}) - ${glsl(size[0])}) - ${glsl(size[0] / 2)};\n` : ''}                u = vec2(u.x, ${glsl(horizon)} - u.y) / FRAME + 0.5;
                // Over and under a picture, its edge goes on, so that a sky has no end.
                u.y = clamp(u.y, 0.0005, 0.9995);
                ${sides === 'mirror' ? '' : 'if (u.x > 0.0 && u.x < 1.0) '}{
                    // The size of a pixel comes from the distance, because a pixel next to this one can see something else.
                    vec2 gx = vec2(footprint(t) * k / FRAME.x, 0.0), gy = vec2(0.0, footprint(t) * k / FRAME.y);
                    // To the sides, a picture that stands across the view is stretched, so it goes over into the haze of the world.
                    a = ${read} * smoothstep(0.17, 0.50, r.direction.y / max(length(r.direction.xy), 1e-6));
                    sum = sum * (1.0 - a.a) + vec4(a.rgb * ${glsl(bright)}, a.a);
                }${i === skies - 1 ? '\n                sum.rgb += sunIn(r.direction) * smoothstep(0.0, 0.06, r.direction.y);' : ''}
            }
`).join('')}            return sum;
        }
        vec3 over(Ray r, float far, vec3 c) { vec4 a = farLight(r, far); return c * (1.0 - a.a) + a.rgb; }
        ${text}
        // A rough mirror sees no picture.
        vec3 env(vec3 p, vec3 d, float rough) {
            vec3 c = envOfWorld(p, ${skies > 0 ? 'besideSun(d)' : 'd'}, rough);
            if (rough > 0.45) return c;
${wets ? `            // Water that moves breaks the picture in its mirror: lights are drawn out to the eye, and bands of wind go over it. It is a little darker.
            vec3 l = vec3(0.0);
            bool wet = rough > 0.0 && rough < 0.03;
            int many = wet ? 4 : 1;
            vec4 w = wet ? tile(vec3(p.x * 0.22, p.y * 1.1, 0.12 * time), 0.10) : vec4(0.0);
` : ''}${skies > 0 ? '            mirror_ = rough > 0.0 ? 1.0 : 0.0;\n' : ''}${wets ? `            for (int k = 0; k < many; k++) {
                vec3 to = d;
                if (wet) to = normalize(vec3(d.x + ${glsl(ripple * 0.01)} * w.w, d.y, max(abs(d.z + ${glsl(ripple)} * (0.030 * ((float(k) + random(51)) / 4.0 - 0.5) + 0.016 * w.y)), 1e-4)));
                l += over(Ray(p, to), 1e6, c);
            }
            l *= (wet ? ${glsl(1 - 0.16 * ripple)} : 1.0) / float(many);
` : '            vec3 l = over(Ray(p, d), 1e6, c);\n'}${skies > 0 ? '            mirror_ = 0.0;\n' : ''}            return mix(l, c, smoothstep(0.15, 0.45, rough));
        }
        // The sky behind a thing lights its edges, and a moon is stronger on them, so that it is seen before a dark world.
        vec3 fill(vec3 p, vec3 n) { return fillOfWorld(p, n) + rimLight.rgb * smoothstep(-0.65, 0.35, n.y) * smoothstep(0.9, 0.2, n.z); }
        vec3 sun(vec3 p) { return sunOfWorld(p) * rimLight.a; }
        // Ground that is behind a layer is hidden by it.
        vec4 air(Ray r, float t) {
            vec4 h = ${airy ? 'airOfWorld(r, t)' : 'vec4(0.0, 0.0, 0.0, 1.0)'}, a = farLight(r, t);
            return vec4(h.rgb * (1.0 - a.a) + a.rgb, h.a * (1.0 - a.a));
        }`,
    })
}

/**
 * A picture for `renderPlates`: `farWorld.plate({ camera, glsl, uniforms })` is a shader with `vec4 light(Ray ray)`, a color and how much of it is there. Its light
 * is kept as it is, up to `bright`, with many samples and nothing of a lens. `size` is the frame of its camera.
 */
farWorld.plate = (options: ShaderOptions, { bright = 2.4, size = [1920, 1080] }: Pick<FarWorldOptions, 'bright' | 'size'> = {}): FilmDefinition => {
    within('farWorld.plate', 'bright', bright, 0.01, 1000)
    for (const key of ['tone', 'exposure'] as const) if (options?.[key] !== undefined) throw new Error(`farWorld.plate: there is ${key}. Leave it out: the light is kept as it is, up to bright`)
    return film({ width: size[0], height: size[1], fps: 30, bloom: 0, background: null }, (s) => {
        s.add(shader({ name: 'plate', samples: { film: 48, most: 96 }, glare: 0, vignette: 0, grain: 0, shutter: 0, ...options, tone: 'plain', exposure: 1 / bright }))
        s.wait(1)
    })
}
/** A ready set: a lake between woods and hills in each hour of a film. `lake.plates` are for `renderPlates`, and `lake.from(folder)` is for `farWorld`. */
farWorld.landscape = (options: LandscapeOptions): Landscape => landscape(options, farWorld.plate)
