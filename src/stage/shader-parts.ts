/**
 * Parts of a picture from GLSL: a world, things, persons and air that do not know of each other. Each part has names of its
 * own, so parts from different films meet in one picture. `composeParts` writes what holds them together.
 */
import { linear } from './color'
import { argumentsOf, bySource, callsOf, fieldsOf, formsIn, functionsOf, GLSL_FUNCTIONS, renamed, topNames, uncommented, wordsIn, type GlslSource } from './gpu-glsl'
import { GLSL_LIBRARY } from './gpu-glsl-library'
import type { Moving, ShaderNumbers, ShaderOptions, ShaderPointsOptions, UniformValue } from './shader'
import { clock } from './track'

type Vec3 = readonly [number, number, number]
type Box = readonly [low: Vec3, high: Vec3]
export type PartKind = 'world' | 'thing' | 'skin' | 'air' | 'tool'

/** Where a thing stands. Angles are in radians. */
export interface PartPlace {
    at: Vec3
    /** A turn around the line that goes up, against the clock from above. */
    turn?: number
    /** A lean to the y of its own, which is the back of a thing that looks to -y. */
    lean?: number
    /** A lean to the x of its own, which is its right. */
    roll?: number
    /** How large it is, as a factor. A thing with 0 is not there. */
    scale?: number
}

/** A lamp that a part brings. The place of a thing moves it. */
export interface PartLamp {
    at: Vec3
    /** A color, or light as three numbers that can be over 1. */
    color: string | Vec3
    /** How far it lights. At a third of it, a surface has its own color. */
    reach: number
    /** The size of the lamp, for soft shadows. Defaults to a twentieth of the reach. */
    radius?: number
}

/** A part of a picture from GLSL: plain data. All names at the top of its GLSL are its own. */
export interface ShaderPart {
    /** What messages call it, and how a film calls its functions: `height` of `stormSea` is `stormSea_height(p)`. Letters and digits. */
    readonly name: string
    readonly kind: PartKind
    /** The functions of its kind. See the guide. */
    readonly glsl: string
    readonly uniforms?: ShaderOptions['uniforms']
    readonly textures?: ShaderOptions['textures']
    readonly points?: Readonly<Record<string, ShaderPointsOptions>>
    /** Where a thing stands: one place or many. They share the code, and `int nth` in the GLSL says which one it is. Without it, the thing is where its GLSL says. */
    readonly at?: Moving<Vec3 | PartPlace | readonly (Vec3 | PartPlace)[]>
    /** A value for each place: a number, two to four numbers, or a color. It is a variable of that name in the GLSL. */
    readonly each?: Readonly<Record<string, Moving<readonly (number | string | readonly number[])[]>>>
    /** What a thing is in, in its own space: how far it goes from its middle, or two corners of a box. What is outside is not looked at. */
    readonly bound?: number | Box
    /** A box for each place, for things that are not of one size. */
    readonly bounds?: Moving<readonly Box[]>
    /** The most steps of a ray in its bound. Defaults to 80. */
    readonly steps?: number
    /** The part of the distance that a ray goes in a step. Less than 1 is for a map that is not quite a distance. Defaults to 0.9. */
    readonly step?: number
    /** Lamps that it brings. */
    readonly lights?: Moving<readonly PartLamp[]>
    /** Another skin for a thing: a part of the kind 'skin', such as `woodSkin()`. It takes the place of the skin that its GLSL has. */
    readonly skin?: ShaderPart
    /** Skins that its GLSL calls, by the names that they have there: `skins: { oak: woodSkin() }` is `Surface oak(vec3 p, inout vec3 n)`. */
    readonly skins?: Readonly<Record<string, ShaderPart>>
    /** Tools that its GLSL calls, by their names: `waves_slope(p)`. */
    readonly needs?: readonly ShaderPart[]
    /** Functions of its GLSL that are for films. */
    readonly gives?: readonly string[]
    /** For a world: how wide its sun is, as its size over its distance. 0.01 is the sun of a clear day. Defaults to 0.02. */
    readonly soft?: number
    /** For a world: how far a thing takes light from what is next to it. Defaults to 0.3. */
    readonly reach?: number
}

// ── One part ────────────────────────────────────────────────────────────────

const KEYS: readonly (keyof ShaderPart)[] = ['name', 'kind', 'glsl', 'uniforms', 'textures', 'points', 'at', 'each', 'bound', 'bounds', 'steps', 'step', 'lights', 'skin', 'skins', 'needs', 'gives', 'soft', 'reach']
const OF_THINGS: readonly (keyof ShaderPart)[] = ['at', 'each', 'bound', 'bounds', 'steps', 'step', 'skin'], OF_WORLDS: readonly (keyof ShaderPart)[] = ['soft', 'reach']
/** The functions of each kind: what they return, and the types of what they take. */
const HOOKS: Record<PartKind, Readonly<Record<string, { returns: string; takes: string; must?: true }>>> = {
    world: {
        // Besides these, vec3 sunColor() with no argument. It came later, and a world can have another function with that name.
        env: { returns: 'vec3', takes: 'vec3 p, vec3 d, float rough', must: true }, toSun: { returns: 'vec3', takes: 'vec3 p', must: true }, sun: { returns: 'vec3', takes: 'vec3 p', must: true }, fill: { returns: 'vec3', takes: 'vec3 p, vec3 n', must: true },
        meet: { returns: 'float', takes: 'Ray r' }, skin: { returns: 'Surface', takes: 'vec3 p, float t, inout vec3 n' }, ground: { returns: 'vec3', takes: 'Ray r, float t, float open, out vec3 mirror, out float shine' },
        air: { returns: 'vec4', takes: 'Ray r, float t' }, lamps: { returns: 'vec3', takes: 'vec3 p, vec3 n' }, area: { returns: 'vec3', takes: 'vec3 p, vec3 n, out vec3 to, out float far, out float soft' },
    },
    thing: {
        map: { returns: 'float', takes: 'vec3 p' }, meet: { returns: 'bool', takes: 'Ray r, inout Hit h' }, skin: { returns: 'Surface', takes: 'vec3 p, float id, inout vec3 n' },
        shadowMap: { returns: 'float', takes: 'vec3 p' }, glowOn: { returns: 'vec3', takes: 'vec3 p, vec3 n' },
    },
    skin: { skin: { returns: 'Surface', takes: 'vec3 p, float id, inout vec3 n', must: true } },
    air: { through: { returns: 'vec4', takes: 'Ray r, float t', must: true }, clear: { returns: 'vec3', takes: 'Ray r, float t' }, glowOn: { returns: 'vec3', takes: 'vec3 p, vec3 n' } },
    tool: {},
}
/** The hooks of air that are found by all of their text. */
const taking = (result: 'float' | 'vec3', name: string, ...types: string[]): RegExp => new RegExp(`\\b${result}\\s+${name}\\s*\\(\\s*${types.map((type) => `(?:(?:const|in|highp|mediump|lowp)\\s+)*${type}\\s+\\w+`).join('\\s*,\\s*')}\\s*\\)`)
const OF_AIR = { clear: taking('vec3', 'clear', 'Ray', 'float'), glowOn: taking('vec3', 'glowOn', 'vec3', 'vec3') } as const
/** What a thing with a formula can say of its shadows: how much of a light it hides from a ray, and how dark it is near it. They came later, so they are found by all of their text. */
const SHADOW_RAY = taking('float', 'shadowRay', 'Ray', 'float', 'float'), DARK_NEAR = taking('float', 'darkNear', 'vec3', 'vec3', 'float')
/** Words that have a meaning in GLSL or in each part, so they cannot be private. */
const RESERVED = new Set(`attribute const uniform varying layout centroid flat smooth break continue do for while switch case default if else in out inout float int uint void bool true false invariant discard return struct precision lowp mediump highp sampler2D sampler3D samplerCube
    mat2 mat3 mat4 mat2x2 mat2x3 mat2x4 mat3x2 mat3x3 mat3x4 mat4x2 mat4x3 mat4x4 vec2 vec3 vec4 ivec2 ivec3 ivec4 uvec2 uvec3 uvec4 bvec2 bvec3 bvec4 main time size Ray Hit Surface Window nth away toEye here`.split(/\s+/))
/** Functions of the library that look at the one map of a film. */
const ONE_MAP = GLSL_LIBRARY.filter(({ calls }) => calls).map(({ name }) => name)

/** What a part can ask about all things. */
const OF_ALL = ['open', 'contact', 'near', 'meetAll', 'lit', 'see', 'through']
/** All functions that one of them calls, and that those call. */
function reached(calls: ReadonlyMap<string, readonly string[]>, from: string, seen = new Set<string>()): Set<string> {
    for (const one of calls.get(from) ?? []) if (!seen.has(one)) { seen.add(one); reached(calls, one, seen) }
    return seen
}

const said = (value: unknown): string => (typeof value === 'function' ? 'a function' : JSON.stringify(value)?.slice(0, 80) ?? String(value))
const isVec = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === 'number' && Number.isFinite(v))
const isBox = (value: unknown): value is Box => Array.isArray(value) && value.length === 2 && value.every(isVec)

const isSkin = (value: unknown): value is ShaderPart => typeof value === 'object' && value !== null && (value as ShaderPart).kind === 'skin'
/** What stands where a skin should be, such as the function woodSkin itself. */
const saidPart = (value: unknown): string => (typeof value === 'object' && value !== null && typeof (value as ShaderPart).kind === 'string' ? `a ${(value as ShaderPart).kind}` : said(value))

/** Stop where `skins` is not skins by their names. */
function noSkins(skins: unknown, stop: (text: string) => never): void {
    if (!skins || typeof skins !== 'object' || Array.isArray(skins) || isSkin(skins)) stop(`skins is ${Array.isArray(skins) ? 'a list' : isSkin(skins) ? 'a skin' : said(skins)}. Give skins by their names in the GLSL, such as skins: { oak: woodSkin() }`)
}

/** Check a part, and stop with a message that has its name. */
function check(part: ShaderPart): ShaderPart {
    if (!part || typeof part !== 'object') throw new Error(`definePart: the part is ${said(part)}. Give { name: 'post', kind: 'thing', bound: 1, glsl: 'float map(vec3 p) { ... } Surface skin(vec3 p, float id, inout vec3 n) { ... }' }`)
    const { name, kind, glsl, uniforms = {}, textures = {}, points = {}, each = {} } = part, skins = part.skins === undefined ? {} : part.skins
    if (typeof name !== 'string' || !/^[a-z][A-Za-z0-9]*$/.test(name) || ['gl', 'vz', 'film'].includes(name)) throw new Error(`definePart: the name of a part is ${said(name)}. Give letters and digits, with a small letter first, such as 'castBell'${['gl', 'vz', 'film'].includes(name) ? `. ${name} is the name of another thing` : ''}`)
    const stop = (text: string): never => { throw new Error(`part ${name}: ${text}`) }
    if (!Object.hasOwn(HOOKS, kind)) stop(`the kind is ${said(kind)}. Give 'world', 'thing', 'skin', 'air' or 'tool'`)
    for (const key of Object.keys(part)) {
        if (!KEYS.includes(key as keyof ShaderPart)) stop(`there is no ${key}. A part has ${KEYS.join(', ')}`)
        if (part[key as keyof ShaderPart] !== undefined && (kind !== 'thing' && OF_THINGS.includes(key as keyof ShaderPart) || kind !== 'world' && OF_WORLDS.includes(key as keyof ShaderPart))) stop(`${key} is for a ${OF_WORLDS.includes(key as keyof ShaderPart) ? 'world' : 'thing'}, and this is ${kind === 'air' ? 'air' : `a ${kind}`}`)
    }
    noSkins(skins, stop)
    // Air can be points alone.
    const points_ = kind === 'air' && Object.keys(points).length > 0
    if (typeof glsl !== 'string' || glsl.trim() === '' && !(kind === 'tool' && part.lights) && !points_) stop('there is no GLSL. Give the functions of its kind in glsl')
    const found = functionsOf(glsl), own = topNames(glsl), given = [...Object.keys(uniforms), ...Object.keys(textures), ...Object.keys(points), ...Object.keys(each), ...Object.keys(skins)]
    for (const [hook, { returns, takes, must }] of Object.entries(HOOKS[kind])) {
        // It came later, and older air can have a function of its own with that name.
        if (Object.hasOwn(OF_AIR, hook) && kind === 'air') continue
        const right = `${returns} ${hook}(${takes})`
        if (!found.has(hook)) { if (must && !points_) stop(`${kind === 'air' ? 'air' : `a ${kind}`} needs ${right}${kind === 'air' ? ', or points' : ''}`); continue }
        const types = (list: readonly string[]) => list.map((one) => one.replace(/\b(?:const|in|highp|mediump|lowp)\s+/g, '').replace(/\s+\w+$/, '').replace(/\s+/g, ' ')).join(', '), got = argumentsOf(glsl, hook)
        if (found.get(hook) !== returns && !(hook === 'map' && found.get(hook) === 'vec2') || types(got) !== types(takes.split(', '))) stop(`it has ${found.get(hook)} ${hook}(${got.join(', ')}). Write ${right}`)
    }
    if (kind === 'thing') {
        if (found.has('map') === found.has('meet')) stop(found.has('map') ? 'it has map and meet. Write one of them' : 'a thing needs float map(vec3 p), the distance to it, or bool meet(Ray r, inout Hit h)')
        if (!found.has('skin') && !part.skin) stop('a thing needs Surface skin(vec3 p, float id, inout vec3 n), or a part of the kind skin: skin: woodSkin()')
        if (part.skin !== undefined && !isSkin(part.skin)) stop(`skin is ${saidPart(part.skin)}. Give a part of the kind skin, such as woodSkin()`)
        if (part.bounds === undefined && !(typeof part.bound === 'number' && part.bound > 0 && Number.isFinite(part.bound)) && !isBox(part.bound)) stop(`bound is ${said(part.bound)}. Give how far it goes from its middle, such as 1.2, or two corners of a box that it is in, such as [[-1, -1, 0], [1, 1, 2]]`)
        if (isBox(part.bound) && part.bound[0].some((v, k) => !(v < (part.bound as Box)[1][k]!))) stop(`bound is ${said(part.bound)}. Give the low corner first, and then the high one`)
        if (part.steps !== undefined && !(Number.isInteger(part.steps) && part.steps >= 8 && part.steps <= 512)) stop(`steps is ${said(part.steps)}. Give a whole number from 8 to 512`)
        if (part.step !== undefined && !(part.step > 0 && part.step <= 1)) stop(`step is ${said(part.step)}. Give a number over 0 and not over 1`)
        if ((part.bounds ?? Object.keys(each)[0]) !== undefined && part.at === undefined) stop(`${part.bounds !== undefined ? 'bounds' : 'each'} needs at: where each one stands`)
    }
    if (kind === 'world') {
        if ((found.has('skin') || found.has('ground')) && !found.has('meet')) stop(`it has ${found.has('skin') ? 'skin' : 'ground'}, and no float meet(Ray r) that says where a ray meets it`)
        if (found.has('meet') && found.has('skin') === found.has('ground')) stop(found.has('skin') ? 'it has skin and ground. Write skin for a floor or a wall, which is lit as a thing, or ground for water, which has a light of its own' : 'it has meet, and no skin for what a ray meets. Write Surface skin(vec3 p, float t, inout vec3 n), or vec3 ground(Ray r, float t, float open, out vec3 mirror, out float shine)')
        for (const key of OF_WORLDS) if (part[key] !== undefined && !((part[key] as number) > 0)) stop(`${key} is ${said(part[key])}. Give a number over 0`)
    }
    for (const entry of ['main', 'light', 'paint', 'mainImage']) if (own.has(entry)) stop(`it has a function ${entry}, and a picture has only one. Write the functions of a ${kind}`)
    for (const one of [...own, ...given]) {
        if (RESERVED.has(one) || GLSL_FUNCTIONS.has(one) || /^(vz_|gl_|_)|__/.test(one)) stop(`${one} cannot be a name of its own, because ${/^(vz_|gl_|_)|__/.test(one) ? 'names that start with _, vz_ or gl_, or have __, are for the library' : 'it is a word of GLSL or of the library'}. Give it another name`)
    }
    for (const one of given) {
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(one)) stop(`${JSON.stringify(one)} cannot be a name in GLSL. Give letters and digits`)
        if (own.has(one)) stop(`its GLSL and its values both have the name ${one}. Give one of them another name`)
        if (given.filter((other) => other === one).length > 1) stop(`two of its values have the name ${one}. Give one of them another name`)
    }
    // A field of a struct is found by its name, so it cannot have a private one.
    for (const { field, struct } of fieldsOf(glsl)) if (own.has(field) || given.includes(field)) stop(`the field ${field} of the struct ${struct} has the name of another thing of the part, which is private. Give one of them another name`)
    for (const [, name_] of glsl.matchAll(/^[ \t]*uniform\s+\w+\s+(\w+)/gm)) if (!given.includes(name_!)) stop(`its GLSL declares the uniform ${name_}, and it has no value. Give it one: uniforms: { ${name_}: ... }`)
    const words = wordsIn(glsl)
    for (const one of ONE_MAP) if (words.has(one) && !own.has(one) && !given.includes(one) && new RegExp(`\\b${one}\\s*\\(`).test(glsl)) stop(`it calls ${one}, which looks at the one map of a film, and a picture of parts has many. ${/shadow/i.test(one) ? 'Call open(p, toLight, far, soft)' : one === 'occlusion' ? 'Call contact(p, n)' : 'Write the rays of the part in meet or in through'}`)
    const calls = callsOf(glsl)
    for (const hook of ['map', 'shadowMap', 'meet']) for (const one of reached(calls, hook)) if (kind === 'thing' && OF_ALL.includes(one) && !own.has(one)) stop(`its ${hook} calls ${one}, which looks at the ${hook === 'meet' ? 'forms' : 'maps'} of all things, so it would call itself. Call it in skin`)
    for (const one of part.gives ?? []) if (!found.has(one)) stop(`it gives ${one}, and its GLSL has no such function`)
    const worn = new Map<string, string>()
    for (const [key, skin] of Object.entries(skins)) {
        if (kind === 'tool') stop('skins is for a thing, a world, air or a skin, and this is a tool')
        if (!isSkin(skin)) stop(`skins.${key} is ${saidPart(skin)}. Give a part of the kind skin, such as woodSkin()`)
        for (const one of skin.gives ?? []) {
            const full = `${key}_${one}`
            if (own.has(full) || given.includes(full)) stop(`${full} is a function of the skin ${key}, and another thing of the part has the same name. Give one of them another name`)
            if (worn.has(full)) stop(`the skins ${worn.get(full)} and ${key} both have a function ${full}. Give one of them another name`)
            worn.set(full, key)
        }
        check(skin)
    }
    // A call that no skin gives is a mistake in that of the skin with the longest name that it starts with.
    for (const [, one] of uncommented(glsl).matchAll(/(?<!\w|\.[ \t]*)([A-Za-z]\w*)\s*\(/g)) {
        if (own.has(one!) || given.includes(one!) || worn.has(one!)) continue
        const key = Object.keys(skins).filter((name_) => one!.startsWith(`${name_}_`)).sort((a, b) => b.length - a.length)[0]
        if (key) stop(`it calls ${one}, and the skin ${key} has no such function. It gives ${(skins[key]!.gives ?? []).map((fn) => `${key}_${fn}`).join(', ') || 'none'}`)
    }
    for (const tool of part.needs ?? []) if (check(tool).kind !== 'tool') stop(`it needs ${tool.name}, which is a ${tool.kind}. Give a part of the kind tool`)
    if (part.skin) check(part.skin)
    return part
}

/**
 * A part of your own for `shader({ parts })`, checked: `definePart({ name: 'post', kind: 'thing', bound: 1, glsl: '...' })`. A part is
 * plain data, and all names at the top of its GLSL are its own.
 */
export function definePart(part: ShaderPart): ShaderPart {
    return check(part)
}

// ── Places ──────────────────────────────────────────────────────────────────

/** With more places than this, they are in a texture, which is read one time for a frame. */
const MANY_PLACES = 32
/** The values of a picture are not over this many vectors. With more, the largest lists of places are in textures, where there is one. A GPU has 1024, and some are for the camera. */
const MOST_VECTORS = 940
/** How many vectors a value takes that does not move. */
const vectorsOf = (value: unknown): number => {
    if (value instanceof Float32Array) return value.length
    if (!Array.isArray(value)) return 1
    const rows = (one: unknown): number => (Array.isArray(one) && one.length === 16 ? 4 : Array.isArray(one) && one.length === 9 ? 3 : 1)
    return value.every((one) => typeof one === 'number') ? (value.length <= 4 ? 1 : [9, 16].includes(value.length) ? rows(value) : value.length) : value.reduce((sum: number, one) => sum + rows(one), 0)
}
/** What the name of a list or of a texture gives besides. */
const DERIVED = ['Count', 'Size', 'Box'] as const
/** A number of `Hit.id` has room for this many. */
const MOST_PLACES = 1024
/** The places of one group, which has a box around it. */
const GROUP = 8
/** How high a thing is that is not there. */
const GONE = -1e5
/** One number of `Hit.id` has the part, the place and the id of the thing itself. */
const ID_PART = 16384, ID_PLACE = 16

const read = <T>(value: Moving<T>, time: number): T => (typeof value === 'function' ? (value as (time: number) => T)(time) : value)

type Quat = readonly [number, number, number, number]
const times = (a: Quat, b: Quat): Quat => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]]
const turnOf = ({ turn = 0, lean = 0, roll = 0 }: PartPlace): Quat => times(times([0, 0, Math.sin(turn / 2), Math.cos(turn / 2)], [Math.sin(-lean / 2), 0, 0, Math.cos(lean / 2)]), [0, Math.sin(roll / 2), 0, Math.cos(roll / 2)])
function turned(q: Quat, v: Vec3): Vec3 {
    const c: Vec3 = [q[1] * v[2] - q[2] * v[1] + q[3] * v[0], q[2] * v[0] - q[0] * v[2] + q[3] * v[1], q[0] * v[1] - q[1] * v[0] + q[3] * v[2]]
    return [v[0] + 2 * (q[1] * c[2] - q[2] * c[1]), v[1] + 2 * (q[2] * c[0] - q[0] * c[2]), v[2] + 2 * (q[0] * c[1] - q[1] * c[0])]
}

const PLACE_KEYS: readonly (keyof PartPlace)[] = ['at', 'turn', 'lean', 'roll', 'scale']
function placesAt(part: ShaderPart, time: number): PartPlace[] {
    const value = read(part.at!, time), list = isVec(value) || !Array.isArray(value) ? [value] : value
    if (list.length === 0 || list.length > MOST_PLACES) throw new Error(`part ${part.name}: at has ${list.length} places at ${time.toFixed(2)} s. Give ${list.length === 0 ? 'at least one, with scale: 0 for one that is not there' : `not over ${MOST_PLACES}`}`)
    return list.map((one: unknown, i): PartPlace => {
        const place = isVec(one) ? { at: one } : one as PartPlace
        const stop = (what: string): never => { throw new Error(`part ${part.name}: ${what} at ${time.toFixed(2)} s. Give a place [x, y, z], or { at: [x, y, z], turn: 0.4, scale: 1 }`) }
        if (!place || typeof place !== 'object' || !isVec(place.at)) return stop(`place ${i} is ${said(one)}`)
        for (const key of PLACE_KEYS) if (key !== 'at' && place[key] !== undefined && !(typeof place[key] === 'number' && Number.isFinite(place[key]))) stop(`${key} of place ${i} is ${said(place[key])}`)
        if (place.scale !== undefined && place.scale < 0) stop(`scale of place ${i} is ${place.scale}`)
        return place
    })
}

interface Row { readonly key: string; readonly size: number; readonly row: number; readonly from: number }
const TYPES = ['float', 'vec2', 'vec3', 'vec4']

/** What the places of a thing are at a time. The boxes are two corners of all of them, and then of each group. */
interface Now { readonly count: number; readonly list: Float32Array; readonly low: number[][]; readonly high: number[][] }

/** Where a place is on a way through all of them that stays near. Places that are near each other are then in one group. */
function nearOrder(balls: readonly (readonly number[])[], low: readonly number[], size: number): number[] {
    const spread = (v: number) => { let n = Math.max(0, Math.min(1023, Math.floor(v * 1023))); n = (n | (n << 16)) & 0x30000ff; n = (n | (n << 8)) & 0x300f00f; n = (n | (n << 4)) & 0x30c30c3; return (n | (n << 2)) & 0x9249249 }
    const codes = balls.map((ball) => (ball[2]! < GONE / 2 ? Infinity : spread((ball[0]! - low[0]!) / size) + 2 * spread((ball[1]! - low[1]!) / size) + 4 * spread((ball[2]! - low[2]!) / size)))
    return balls.map((_, i) => i).sort((a, b) => (codes[a]! < codes[b]! ? -1 : codes[a]! > codes[b]! ? 1 : a - b))
}

/** The numbers of the places of a thing at a time, four in a row. `rows` of them are one place. */
class Places {
    readonly moves: boolean
    /** They are in a texture, and not in uniforms. */
    texture: boolean
    /** How many vectors they take as uniforms. A list that changes its length has room for more. */
    readonly vectors: number
    readonly rows: number
    readonly eachOf: readonly Row[]
    readonly many: boolean
    private readonly made = new Map<number, Now>()
    private still: Now | null = null
    private sheets = new WeakMap<object, ShaderNumbers>()

    constructor(readonly part: ShaderPart) {
        const { at, each = {}, bounds } = part
        this.moves = [at, bounds, ...Object.values(each)].some((value) => typeof value === 'function')
        // The places at the moment when the picture is made say what kind of numbers they are.
        const start = clock.now, count = placesAt(part, start).length
        this.texture = count > MANY_PLACES
        this.many = count > GROUP
        const used: number[] = [], first_ = bounds === undefined ? 3 : 5
        this.eachOf = Object.entries(each).map(([key, value]) => {
            const list = read(value, start), size = this.numbersOf(key, Array.isArray(list) ? list[0] : list, 0, start).length
            // The first row with room for it.
            let k = used.findIndex((n) => n + size <= 4)
            if (k < 0) { k = used.length; used.push(0) }
            const from = used[k]!
            used[k] = from + size
            return { key, size, row: first_ + k, from }
        })
        this.rows = first_ + used.length
        const step = 2 ** Math.max(2, Math.floor(Math.log2(count)) - 1), room = this.moves ? Math.ceil(count / step) * step : count
        this.vectors = this.rows * room + (this.many ? 2 * (Math.ceil(room / GROUP) + 1) : 0)
    }

    private numbersOf(key: string, value: unknown, i: number, time: number): number[] {
        if (typeof value === 'number' && Number.isFinite(value)) return [value]
        if (typeof value === 'string') return linear(value)
        if (Array.isArray(value) && value.length >= 2 && value.length <= 4 && value.every((v) => typeof v === 'number' && Number.isFinite(v))) return value
        throw new Error(`part ${this.part.name}: ${key} of place ${i} is ${said(value)} at ${time.toFixed(2)} s. Give a number, two to four numbers, or a color`)
    }

    at(time: number): Now {
        if (this.still) return this.still
        const known = this.made.get(time)
        if (known) return known
        const { part, rows } = this, places = placesAt(part, time), count = places.length
        if (!this.texture && count > 2 * MANY_PLACES) throw new Error(`part ${part.name}: at has ${count} places at ${time.toFixed(2)} s, and not over ${MANY_PLACES} when the picture was made. Give all of them from the start, with scale: 0 for one that is not there`)
        const boxes = part.bounds === undefined ? null : read(part.bounds, time), one = part.bound
        if (boxes && (!Array.isArray(boxes) || boxes.length !== count || !boxes.every(isBox))) throw new Error(`part ${part.name}: bounds has ${Array.isArray(boxes) ? `${boxes.length} boxes` : said(boxes)} at ${time.toFixed(2)} s, and there are ${count} places. Give two corners for each place`)
        const made = places.map((place, i) => {
            // What is not there is far under all.
            const there = place.scale !== 0, turn = turnOf(place), scale = there ? place.scale ?? 1 : 1e-3, box: Box = boxes ? boxes[i]! : typeof one === 'number' ? [[-one, -one, -one], [one, one, one]] : one as Box, down = there ? 0 : GONE
            // The fourth number of a turn is that of its other three, so that its place has room for the number of the thing.
            const q = turn.map((v) => (turn[3] < 0 ? -v : v)) as unknown as Quat, middle = turned(q, [0, 1, 2].map((k) => (box[0][k]! + box[1][k]!) / 2 * scale) as unknown as Vec3)
            const radius = (boxes || typeof one !== 'number' ? Math.hypot(...[0, 1, 2].map((k) => (box[1][k]! - box[0][k]!) / 2)) : one) * scale
            return { place, q, scale, box, down, ball: [place.at[0] + middle[0], place.at[1] + middle[1], place.at[2] + middle[2] + down, radius] }
        })
        const balls = made.map(({ ball }) => ball), around = (some: readonly number[][]) => {
            const there = some.filter((ball) => ball[2]! > GONE / 2), all = there.length > 0 ? there : some
            return [0, 1].map((side) => [...[0, 1, 2].map((k) => (side === 0 ? Math.min(...all.map((ball) => ball[k]! - ball[3]!)) : Math.max(...all.map((ball) => ball[k]! + ball[3]!)))), 0])
        }
        const whole = around(balls), order = this.many ? nearOrder(balls, whole[0]!, Math.max(1e-9, ...[0, 1, 2].map((k) => whole[1]![k]! - whole[0]![k]!))) : made.map((_, i) => i)
        const list = new Float32Array(count * rows * 4)
        order.forEach((i, slot) => {
            const { place, q, scale, box, down, ball } = made[i]!, o = slot * rows * 4
            list.set([place.at[0], place.at[1], place.at[2] + down, scale, q[0], q[1], q[2], i, ...ball], o)
            if (boxes) list.set([...box[0], 0, ...box[1], 0], o + 12)
        })
        for (const { key, size, row, from } of this.eachOf) {
            const values = read(part.each![key]!, time)
            if (!Array.isArray(values) || values.length !== count) throw new Error(`part ${part.name}: ${key} has ${Array.isArray(values) ? `${values.length} values` : said(values)} at ${time.toFixed(2)} s, and there are ${count} places. Give one for each place`)
            order.forEach((i, slot) => {
                const numbers = this.numbersOf(key, values[i], i, time)
                if (numbers.length !== size) throw new Error(`part ${part.name}: ${key} of place ${i} is ${said(values[i])} at ${time.toFixed(2)} s, and that of place 0 is ${size === 1 ? 'a number' : `${size} numbers`}. Give one kind of value`)
                list.set(numbers, (slot * rows + row) * 4 + from)
            })
        }
        const groups = [whole, ...Array.from({ length: Math.ceil(count / GROUP) }, (_, g) => around(order.slice(g * GROUP, g * GROUP + GROUP).map((i) => balls[i]!)))]
        const result: Now = { count, list, low: groups.map(([low]) => low!), high: groups.map(([, high]) => high!) }
        if (!this.moves) this.still = result
        else {
            if (this.made.size > 160) this.made.clear()
            this.made.set(time, result)
        }
        return result
    }

    /** One row of all places, for a uniform. */
    row(k: number, time: number): number[][] {
        const { count, list } = this.at(time)
        return Array.from({ length: count }, (_, i) => [...list.subarray((i * this.rows + k) * 4, (i * this.rows + k) * 4 + 4)])
    }

    /** All rows and the groups as a texture, with room, so that a new number of places seldom makes a new program. */
    sheet(time: number): ShaderNumbers {
        const now = this.at(time), known = this.sheets.get(now)
        if (known) return known
        const { count, list, low, high } = now, room = this.room(count), array = new Float32Array((room * this.rows + 2 * (room / GROUP + 1) + 1) * 4)
        array.set(list)
        array[array.length - 4] = count
        array.set(low.flatMap((corner, g) => [...corner, ...high[g]!]), room * this.rows * 4)
        const made: ShaderNumbers = { kind: 'numbers', array, size: [array.length / 4], channels: 4, smooth: false, repeat: false }
        this.sheets.set(now, made)
        return made
    }
    room(count: number): number { return 2 ** Math.ceil(Math.log2(Math.max(count, MANY_PLACES))) }
}

/** A GPU has at least this many textures for one picture, and most have no more. */
const MOST_TEXTURES = 16

// ── Many parts ──────────────────────────────────────────────────────────────

export interface Composed {
    readonly glsl: string
    readonly uniforms: NonNullable<ShaderOptions['uniforms']>
    readonly textures: NonNullable<ShaderOptions['textures']>
    readonly points: ShaderOptions['points']
    readonly sources: readonly GlslSource[]
}

/** A part with its private names. */
interface Placed { readonly part: ShaderPart; readonly id: string; readonly file: number; readonly found: ReadonlyMap<string, string>; readonly places: Places | null; readonly number: number; skin?: Placed; skins?: readonly Worn[] }
/** A skin that a part or a film calls, with its name there. */
interface Worn { readonly key: string; readonly skin: Placed }

/** What stands in for a world where a film writes the light. */
const NEUTRAL: ShaderPart = {
    name: 'neutral', kind: 'world',
    glsl: `vec3 env(vec3 p, vec3 d, float rough) { return mix(vec3(0.20, 0.19, 0.18), vec3(0.85, 0.88, 0.92), smoothstep(-0.4 - rough, 0.4 + rough, d.z)); }
vec3 toSun(vec3 p) { return normalize(vec3(-0.6, -0.55, 0.6)); }
vec3 sun(vec3 p) { return vec3(2.0, 1.9, 1.75); }
vec3 fill(vec3 p, vec3 n) { return mix(vec3(0.16, 0.15, 0.14), vec3(0.42, 0.44, 0.48), 0.5 + 0.5 * n.z); }`,
}

/** Are two values the same for a picture? Two functions are, where they are one. */
function same(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) return true
    if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false
    const list = (one: object): one is ArrayLike<unknown> => Array.isArray(one) || ArrayBuffer.isView(one)
    if (list(a) && list(b)) return a.length === b.length && Array.prototype.every.call(a, (value, i) => same(value, b[i]))
    return Object.getPrototypeOf(a) === Object.prototype && Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([key, value]) => Object.hasOwn(b, key) && same(value, (b as Record<string, unknown>)[key]))
}

/** The functions of the composer that a film calls, with what they take. A film can have its own with other arguments. */
const API: Readonly<Record<string, readonly string[]>> = { open: ['vec3,vec3', 'vec3,vec3,float,float'], contact: ['vec3,vec3', 'vec3,vec3,float'], near: ['vec3'], meetAll: ['Ray,float'], lit: ['Hit,Ray'], see: ['Ray'], through: ['Ray,float'], placeOf: ['Hit'] }
/** What the composer has beside its functions. */
const WORLD_LIGHT = ['worldSun', 'worldSunColor', 'worldSunWay', 'worldFill', 'worldEnv', 'worldAir'] as const
const OF_COMPOSER: ReadonlySet<string> = new Set(['nth', 'away', 'toEye', 'here', ...WORLD_LIGHT])
/** Functions of a film that the library or the picture calls by their names, and structs of the library. */
const CALLED: ReadonlySet<string> = new Set(['light', 'map', 'land', 'air', 'airLight', 'shadowMap', 'Ray', 'Hit', 'Surface', 'Window'])
const LIBRARY: ReadonlySet<string> = new Set(GLSL_LIBRARY.filter(({ hidden }) => !hidden).map(({ name }) => name))
/** What a name of a film has in front of it, where a part, the composer or the library has that name too. */
export const FILM_NAMES = 'film_'

/**
 * The GLSL of parts and of a film as one text, with the values of all of them. A film with skins and no parts gets the skins alone,
 * and nothing of what holds parts together.
 */
export function composeParts(who: string, options: ShaderOptions): Composed {
    const { glsl: film = '' } = options, worn = options.skins === undefined ? {} : options.skins, alone = options.parts === undefined, parts = options.parts ?? []
    if (!Array.isArray(parts) || parts.length === 0 && !alone) throw new Error(`${who}: parts is ${said(parts)}. Give a list of parts, such as [studio(), block({ words: ['HELLO'] })]`)
    if (options.up === 'y') throw new Error(`${who}: ${alone ? 'skins' : 'parts'} have z up. Leave up out`)
    noSkins(worn, (text) => { throw new Error(`${who}: ${text}`) })
    const list: ShaderPart[] = [], skinOf = new Map<number, number>(), calls: { of: number; key: string; skin: number }[] = []
    const put = (part: ShaderPart): number => {
        const before = part.kind === 'tool' ? list.findIndex((one) => one.kind === 'tool' && one.name === part.name) : part.kind === 'skin' ? list.findIndex((one) => one.kind === 'skin' && same(one, part)) : -1
        try { check(part) } catch (error) { throw new Error(`${who}: ${(error as Error).message}`) }
        if (before >= 0 && !(['glsl', 'uniforms', 'textures', 'points', 'lights', 'needs'] as const).every((key) => same(list[before]![key], part[key]))) throw new Error(`${who}: there are two tools ${part.name}, and their GLSL or their values are not the same. Give one of them another name`)
        // The same tool, and the same skin of some things, is there one time.
        if (before >= 0) return before
        for (const tool of part.needs ?? []) put(tool)
        // A skin comes before the one that wears it.
        const inner = Object.entries(part.skins ?? {}).map(([key, skin]) => ({ key, skin: part.kind === 'skin' ? put(skin) : -1, own: skin }))
        const of = list.push(part) - 1
        if (part.skin) skinOf.set(of, put(part.skin))
        for (const { key, skin, own } of inner) calls.push({ of, key, skin: skin < 0 ? put(own) : skin })
        return of
    }
    parts.forEach((part, i) => {
        if (!part || typeof part !== 'object' || Array.isArray(part)) throw new Error(`${who}: part ${i} is ${said(part)}. Give a part, such as studio(), and not the function or a list`)
        // A skin is worn by a thing, or called by the film.
        if (part.kind === 'skin') throw new Error(`${who}: part ${i} is the skin ${part.name}, and nothing wears it. Give it to a thing: skin: ${part.name}(), or to the film: skins: { name: ${part.name}() }`)
        put(part)
    })
    const filmNames = topNames(film), wornNames = new Map<string, string>(), filmCalls = Object.entries(worn).map(([key, skin]) => {
        const stop = (text: string): never => { throw new Error(`${who}: ${text}`) }
        if (!isSkin(skin)) stop(`skins.${key} is ${saidPart(skin)}. Give a part of the kind skin, such as woodSkin()`)
        if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(key) || RESERVED.has(key) || GLSL_FUNCTIONS.has(key) || /^(vz_|gl_|_)|__/.test(key)) stop(`${JSON.stringify(key)} cannot be the name of a skin in GLSL. Give it another one, with letters and digits`)
        for (const one of [key, ...(skin.gives ?? []).map((name) => `${key}_${name}`)]) {
            if (wornNames.has(one)) stop(`the skins ${wornNames.get(one)} and ${key} both have the name ${one}. Give one of them another name`)
            wornNames.set(one, key)
            if (filmNames.has(one)) stop(`the GLSL has ${one}, and the skin ${key} has that name too. Give one of them another name`)
            for (const given of [options.uniforms, options.textures, options.points]) if (given && Object.hasOwn(given, one)) stop(`a value and a skin have the name ${one}. Give one of them another name`)
        }
        return { key, skin: put(skin) }
    })
    const ownLight = functionsOf(film).has('light'), worlds = list.filter(({ kind }) => kind === 'world')
    if (worlds.length > 1) throw new Error(`${who}: there are ${worlds.length} worlds, ${worlds.map(({ name }) => name).join(' and ')}. Give one`)
    if (alone && filmCalls.length === 0) throw new Error(`${who}: skins is ${said(worn)}. Give a skin by its name in the GLSL, such as skins: { oak: woodSkin() }`)
    if (worlds.length === 0 && !ownLight && !alone) throw new Error(`${who}: there is no world among the parts. Give one, such as studio(), or write vec3 light(Ray ray) in glsl`)
    if (functionsOf(film).has('paint') || functionsOf(film).has('mainImage')) throw new Error(`${who}: ${alone ? 'skins' : 'parts'} are in space, and the GLSL has ${functionsOf(film).has('paint') ? 'paint' : 'mainImage'}. Write vec3 light(Ray ray), or leave glsl out`)
    if (worlds.length === 0 && !alone) put(NEUTRAL)
    // The first of a name has it. A second one has the next number that is no name of another part.
    const names = new Set(list.map(({ name }) => name)), taken = new Set<string>()
    const idOf = (name: string): string => {
        let id = name
        for (let n = 2; taken.has(id) || id !== name && names.has(id); n++) id = `${name}${n}`
        taken.add(id)
        return `${id}_`
    }
    // The numbers of the text of the film and of the composer are 1 and 0.
    const all: Placed[] = list.map((part, number) => ({ part, id: idOf(part.name), file: number + 2, found: functionsOf(part.glsl), places: part.kind === 'thing' && part.at !== undefined ? new Places(part) : null, number }))
    for (const [of, skin] of skinOf) all[of]!.skin = all[skin]!
    for (const one of all) one.skins = calls.filter(({ of }) => of === one.number).map(({ key, skin }) => ({ key, skin: all[skin]! }))
    const filmWears = filmCalls.map(({ key, skin }): Worn => ({ key, skin: all[skin]! }))
    const world = all.find(({ part }) => part.kind === 'world')!, lamps = lampsOf(all), given = [options, ...list]
    // Besides the textures of the parts and of the film, the library reads its noise.
    const noise = new Set(GLSL_LIBRARY.filter(({ code }) => code.includes('vz_tileAt')).map(({ name }) => name)), ofLibrary = [film, ...list.map(({ glsl }) => glsl)].some((text) => [...wordsIn(text)].some((word) => noise.has(word))) ? 2 : 1
    // With places in uniforms, a picture has motion blur of them. Where there is no room for all, the largest are in a texture that is free.
    const listed = all.flatMap(({ places }) => (places && !places.texture ? [places] : [])).sort((a, b) => b.vectors - a.vectors)
    let room = MOST_VECTORS - listed.reduce((sum, { vectors }) => sum + vectors, 0) - given.flatMap(({ uniforms: values = {} }) => Object.values(values)).reduce<number>((sum, value) => sum + vectorsOf(value), 0) - Object.values(lamps ?? {}).reduce<number>((sum, value) => sum + vectorsOf(read(value, clock.now)), 0)
    let free = MOST_TEXTURES - ofLibrary - all.filter(({ places }) => places?.texture).length - given.reduce((sum, one) => sum + Object.keys(one.textures ?? {}).length + Object.keys(one.points ?? {}).length, 0)
    for (; room < 0 && free > 0 && listed.length > 0; free--) { const largest = listed.shift()!; largest.texture = true; room += largest.vectors }

    const uniforms: Record<string, unknown> = {}, textures: Record<string, unknown> = {}, points: Record<string, ShaderPointsOptions> = {}, sources: GlslSource[] = []
    const texts = new Map<Placed, string>(), head: string[] = [], privates = new Set<string>()
    for (const one of all) {
        const { part, id, file, places } = one, own = new Set(topNames(part.glsl)), add = (into: Record<string, unknown>, from: Readonly<Record<string, unknown>> = {}) => { for (const [name, value] of Object.entries(from)) { into[id + name] = value; own.add(name) } }
        add(uniforms, part.uniforms)
        add(textures, part.textures)
        add(points as Record<string, unknown>, part.points as Record<string, unknown> | undefined)
        for (const name of [...Object.keys(part.uniforms ?? {}), ...Object.keys(part.textures ?? {})]) for (const also of DERIVED) own.add(name + also)
        for (const key of Object.keys(part.each ?? {})) own.add(key)
        for (const { key, skin } of one.skins ?? []) for (const name of [key, ...(skin.part.gives ?? []).map((fn) => `${key}_${fn}`)]) own.add(name)
        const rename = new Map([...own].map((name) => [name, id + name]))
        // A part has random numbers of its own.
        if (/\brandom\s*\(/.test(part.glsl) && !own.has('random')) { rename.set('random', `${id}random`); head.push(`float ${id}random(int k) { return random(k, ${one.number + 1}); }\nfloat ${id}random(int k, int stream) { return random(k, ${one.number + 1} + ${all.length + 1} * stream); }`) }
        for (const name of rename.values()) privates.add(name)
        // A thing asks about all things in its own space.
        if (part.kind === 'thing' || part.kind === 'skin') for (const name of ['open', 'contact', 'near']) if (!own.has(name)) rename.set(name, `vzMine_${name}`)
        for (const { key, size } of places?.eachOf ?? []) head.push(`${TYPES[size - 1]} ${id}${key};`)
        texts.set(one, renamed(part.glsl, rename))
        sources.push({ file, name: id.slice(0, -1), prefix: id, text: part.glsl })
        if (places) {
            if (places.texture) {
                textures[`${id}vzRows`] = places.moves ? (time: number) => places.sheet(time) : places.sheet(0)
            } else {
                for (let k = 0; k < places.rows; k++) uniforms[`${id}vzRow${k}`] = places.moves ? (time: number) => places.row(k, time) : places.row(k, 0)
                if (places.many) for (const side of ['low', 'high'] as const) uniforms[`${id}vz${side === 'low' ? 'Low' : 'High'}`] = places.moves ? (time: number) => places.at(time)[side] : places.at(0)[side]
            }
        }
    }
    if (lamps) Object.assign(uniforms, lamps)
    // A name of the film that a part, the composer or the library has too is another one inside, so that each has its own.
    const inside = new Map<string, string>(), meets = (name: string) => LIBRARY.has(name) || privates.has(name) || OF_COMPOSER.has(name) || /^vz[A-Z]/.test(name)
    for (const name of topNames(film)) if (!CALLED.has(name) && (meets(name) || API[name]?.some((takes) => formsIn(film, name).some((form) => form.join(',') === takes)))) inside.set(name, FILM_NAMES + name)
    for (const [given, made] of [[options.uniforms, uniforms], [options.textures, textures], [options.points, points]] as const) for (const [name, value] of Object.entries(given ?? {})) {
        if (made === uniforms && LIBRARY.has(name) && new RegExp(`\\b${name}\\s*\\(`).test(film)) throw new Error(`${who}: ${name} is a function of the library, and a uniform has the same name. Give the uniform another name`)
        const own = meets(name) || Object.hasOwn(API, name) || DERIVED.some((also) => privates.has(name + also)) ? FILM_NAMES + name : name
        if (own !== name) for (const also of ['', ...DERIVED]) inside.set(name + also, own + also)
        ;(made as Record<string, unknown>)[own] = value
    }
    sources.unshift({ file: 1, name: '', prefix: inside.size > 0 ? FILM_NAMES : '', text: film })
    const reads = Object.keys(textures).length + ofLibrary
    if (reads > MOST_TEXTURES) throw new Error(`${who}: the picture reads ${reads} textures with those of the library, and a GPU has ${MOST_TEXTURES} for one picture: ${bySource(Object.keys(textures).map((name) => [name, 1]), sources)}. Put words on one sheet with letters(['ADA', 'GRACE']), or draw some of the parts in a picture of their own`)
    for (const { key, skin } of filmWears) for (const name of [key, ...(skin.part.gives ?? []).map((fn) => `${key}_${fn}`)]) if (meets(name) || Object.hasOwn(API, name)) inside.set(name, FILM_NAMES + name)
    // A skin that asks nothing needs no way back, and the program is shorter.
    const asks = all.some(({ part }) => ['thing', 'skin', 'tool'].includes(part.kind) && ['open', 'contact', 'near'].some((name) => wordsIn(part.glsl).has(name) && !topNames(part.glsl).has(name)))
    if (alone && asks) throw new Error(`${who}: the skin ${all.find(({ part }) => part.kind === 'skin' && ['open', 'contact', 'near'].some((name) => wordsIn(part.glsl).has(name)))?.part.name ?? ''} asks about all things with open, contact or near, and there are no parts. Give parts: [...]`)
    const wears = all.some(({ part }) => part.kind === 'skin'), asked = WORLD_LIGHT.filter((name) => all.some(({ part }) => part.kind === 'air' && wordsIn(part.glsl).has(name) && !topNames(part.glsl).has(name)))
    const order: PartKind[] = ['tool', 'skin', 'world', 'thing', 'air'], seen = Object.keys(points).length > 0
    const glsl = [
        ...(alone ? [ALONE] : [AHEAD, ...(asks ? [ASKING] : [])]), ...(wears ? [WEARS] : []), ...head,
        ...order.flatMap((kind) => [...(kind === 'air' && asked.length > 0 ? [worldLight(world, asked)] : []), ...all.filter(({ part }) => part.kind === kind).map((one) => `${wearing(one.id, one.skins ?? [], kind)}#line 1 ${one.file}\n${texts.get(one)!}\n#line 1 0`)]),
        ...(alone ? [] : [composer(all, world, { lamps: !!lamps, seen, asks, wears, beyond: /\bbeyond\s*\(/.test(uncommented(film)) && !filmNames.has('beyond') && ![options.uniforms, options.textures, options.points, worn].some((all) => all && Object.hasOwn(all, 'beyond')) }), ...(ownLight ? [] : ['vec3 light(Ray ray) { return see(ray); }'])]),
        ...(filmWears.length > 0 ? [wearing('', filmWears.map((one) => ({ ...one, key: inside.get(one.key) ?? one.key })), 'film')] : []),
        '#line 1 1', inside.size > 0 ? renamed(film, inside) : film,
    ].join('\n')
    return { glsl, uniforms: uniforms as Composed['uniforms'], textures: textures as Composed['textures'], points: Object.keys(points).length > 0 ? points : undefined, sources }
}

/** The lamps of all parts as two lists: the places with the sizes, and the lights with the reaches. */
function lampsOf(all: readonly Placed[]): Record<string, Moving<UniformValue>> | null {
    const bring = all.filter(({ part }) => part.lights !== undefined)
    if (bring.length === 0) return null
    const at = (time: number) => bring.flatMap(({ part, places }) => {
        const list = read(part.lights!, time), poses = places ? placesAt(part, time) : [{ at: [0, 0, 0] as Vec3 }]
        if (!Array.isArray(list)) throw new Error(`part ${part.name}: lights is ${said(list)}. Give a list of lamps: [{ at: [0, 0, 1], color: '#ffc890', reach: 3 }]`)
        return poses.filter((pose: PartPlace) => pose.scale !== 0).flatMap((pose: PartPlace) => list.map((lamp: PartLamp, i: number) => {
            if (!lamp || !isVec(lamp.at) || !(lamp.reach > 0) || !(typeof lamp.color === 'string' || isVec(lamp.color))) throw new Error(`part ${part.name}: lamp ${i} is ${said(lamp)} at ${time.toFixed(2)} s. Give { at: [x, y, z], color: '#ffc890', reach: 3 }`)
            const scale = pose.scale ?? 1, p = turned(turnOf(pose), lamp.at.map((v) => v * scale) as unknown as Vec3), color = typeof lamp.color === 'string' ? linear(lamp.color) : lamp.color, reach = lamp.reach * scale
            return { where: [pose.at[0] + p[0], pose.at[1] + p[1], pose.at[2] + p[2], (lamp.radius ?? lamp.reach / 20) * scale], light: [...color, reach] }
        }))
    })
    const moves = bring.some(({ part }) => typeof part.lights === 'function' || typeof part.at === 'function'), some = (time: number) => { const list = at(time); return list.length > 0 ? list : [{ where: [0, 0, 0, 1], light: [0, 0, 0, 1e-3] }] }
    return moves ? { vzLampAt: (t) => some(t).map((one) => one.where), vzLampLight: (t) => some(t).map((one) => one.light) } : { vzLampAt: some(0).map((one) => one.where), vzLampLight: some(0).map((one) => one.light) }
}

// ── What holds the parts together ───────────────────────────────────────────

/** What each part can call, and what the composer says to it: which place it is, how far the eye is, and where. */
const AHEAD = `#line 1 0
int nth = 0;
float away = 1.0, vzFrom = 0.0;
vec3 toEye = vec3(0.0, 0.0, 1.0), here = vec3(0.0);
float open(vec3 p, vec3 l, float far, float soft);
float open(vec3 p, vec3 l);
float contact(vec3 p, vec3 n, float reach);
float contact(vec3 p, vec3 n);
float near(vec3 p);
bool vzBall(Ray r, vec4 b, float far) { vec3 o = b.xyz - r.origin; float k = dot(o, r.direction), h = b.w * b.w - dot(o, o) + k * k; if (h < 0.0) return false; h = sqrt(h); return k + h > 0.0 && k - h < far; }
bool vzBox(Ray r, vec3 low, vec3 high, float far) { float a, e; return inBox(r, low, high, a, e) && a < far; }
bool vzPastBox(vec3 p, vec3 l, vec3 low, vec3 high, float far, float soft) { float a, e, w = soft * length(p - 0.5 * (low + high)); return !inBox(Ray(p, l), low - w, high + w, a, e) || a > far; }
// A turn is three numbers, because the fourth is that of the other ones.
vec3 vzTurn(vec3 v, vec3 q) { return v + 2.0 * cross(q, cross(q, v) + sqrt(max(1.0 - dot(q, q), 0.0)) * v); }
vec3 vzUnturn(vec3 v, vec3 q) { return v + 2.0 * cross(q, cross(q, v) - sqrt(max(1.0 - dot(q, q), 0.0)) * v); }
bool vzPast(vec3 p, vec3 l, vec4 b, float far, float soft) { vec3 o = b.xyz - p; float k = dot(o, l), w = b.w + soft * max(k, 0.0); return k < -b.w || k - b.w > far || dot(o, o) - k * k > w * w; }`

/** What a skin can read in a picture with no parts. */
const ALONE = `#line 1 0
int nth = 0;
float away = 1.0;
vec3 toEye = vec3(0.0, 0.0, 1.0), here = vec3(0.0);`

/** What a skin needs besides: how far the eye is in units of the world, and up to which roughness a mirror looks for things. A skin has rough and smooth places side by side, and with one hard end one of two places that are next to each other would have a wall in its mirror, and the other one the sky behind it. */
const WEARS = 'float vzAway = 1.0, vzMirror = 0.5;'

/** The light of the world, for the air. */
const worldLight = ({ id, part, found }: Placed, asked: readonly string[]): string => `vec3 worldSun(vec3 p) { return ${id}sun(p); }\nvec3 worldSunColor(vec3 p) { return ${found.get('sunColor') === 'vec3' && formsIn(part.glsl, 'sunColor').some((form) => form.length === 0) ? `${id}sunColor()` : `${id}sun(p)`}; }\nvec3 worldSunWay(vec3 p) { return ${id}toSun(p); }\nvec3 worldFill(vec3 p, vec3 n) { return ${id}fill(p, n); }${asked.includes('worldEnv') ? `\nvec3 worldEnv(vec3 p, vec3 d, float rough) { return ${id}env(p, d, rough); }` : ''}${asked.includes('worldAir') ? `\nvec4 worldAir(Ray r, float t) { return ${found.has('air') ? `${id}air(r, t)` : 'vec4(0.0, 0.0, 0.0, 1.0)'}; }` : ''}`

/** The skins that a part or a film calls, by the names that they have there. What is no thing has no number of a place, and a film says which hit it is. */
const wearing = (id: string, skins: readonly Worn[], kind: PartKind | 'film'): string => skins.map(({ key, skin }) => {
    const name = id + key, set = kind === 'thing' || kind === 'skin' ? '' : 'nth = 0; '
    return `${kind === 'film' ? `Surface ${name}(inout Hit h, Ray r) { ${set}away = vzAway = h.t; toEye = -r.direction; here = r.origin + r.direction * h.t; return ${skin.id}skin(h.p, h.id, h.n); }` : `Surface ${name}(vec3 p, inout vec3 n) { ${set}return ${skin.id}skin(p, 0.0, n); }`}\n${(skin.part.gives ?? []).map((fn) => `#define ${name}_${fn} ${skin.id}${fn}\n`).join('')}`
}).join('')

/** What a skin has that asks about all things: the thing that it is of, with its place, and the questions in the space of that thing. */
const ASKING = `// The thing whose skin runs, and its place, so that a question about all things goes back to it. -1 is none.
int vzWho = -1, vzWhich = 0;
vec3 vzMineTo(vec3 p);
vec3 vzMineWay(vec3 d);
float vzMineScale();
float vzMine_open(vec3 p, vec3 l, float far, float soft) { return open(vzMineTo(p), vzMineWay(l), far * vzMineScale(), soft); }
float vzMine_open(vec3 p, vec3 l) { return open(vzMineTo(p), vzMineWay(l)); }
float vzMine_contact(vec3 p, vec3 n, float reach) { return contact(vzMineTo(p), vzMineWay(n), reach * vzMineScale()); }
float vzMine_contact(vec3 p, vec3 n) { return contact(vzMineTo(p), vzMineWay(n)); }
float vzMine_near(vec3 p) { return near(vzMineTo(p)) / vzMineScale(); }`

const float = (value: number): string => { const text = String(value); return /[.e]/.test(text) ? text : `${text}.0` }
const vec3 = (value: Vec3): string => `vec3(${value.map(float).join(', ')})`

/** Can it be dark near it? */
const darkens = ({ part, found }: Placed): boolean => found.has('map') || found.has('shadowMap') || found.has('meet') && DARK_NEAR.test(uncommented(part.glsl))

/** The functions of one thing that look at all of its places. */
function thing(one: Placed, asks: boolean): string {
    const { part, id: X, found, places, number } = one, count = places ? (places.texture ? `${X}vzMany()` : `${X}vzRow0Count`) : '1'
    const row = (k: number, i = 'i') => (places!.texture ? `texelFetch(${X}vzRows, ivec2((${i} * ${places!.rows} + ${k}) % 1024, (${i} * ${places!.rows} + ${k}) / 1024), 0)` : `${X}vzRow${k}[${i}]`)
    const room = `${X}vzRoom`, corner = (side: 0 | 1, g: string) => (places?.texture ? `texelFetch(${X}vzRows, ivec2((${room} * ${places.rows} + 2 * (${g}) + ${side}) % 1024, (${room} * ${places.rows} + 2 * (${g}) + ${side}) / 1024), 0).xyz` : `${X}vz${side === 0 ? 'Low' : 'High'}[${g}].xyz`)
    const own = part.bounds === undefined ? (typeof part.bound === 'number' ? [vec3([-part.bound, -part.bound, -part.bound]), vec3([part.bound, part.bound, part.bound])] : (part.bound as Box).map(vec3)) : [`${row(3)}.xyz`, `${row(4)}.xyz`]
    const darks = darkens(one) && !found.has('map') && !found.has('shadowMap'), maps = found.has('map'), map = `${X}map(q)${found.get('map') === 'vec2' ? '.x' : ''}`, block = found.has('shadowMap') ? `${X}shadowMap(q)` : map
    const ball = places ? row(2) : (() => { const b = typeof part.bound === 'number' ? { c: [0, 0, 0] as Vec3, r: part.bound } : { c: [0, 1, 2].map((k) => ((part.bound as Box)[0][k]! + (part.bound as Box)[1][k]!) / 2) as unknown as Vec3, r: Math.hypot(...[0, 1, 2].map((k) => ((part.bound as Box)[1][k]! - (part.bound as Box)[0][k]!) / 2)) }; return `vec4(${b.c.map(float).join(', ')}, ${float(b.r)})` })()
    /** A loop over the places. `skip` says if a box, from low_ to high_, has nothing for it. */
    const loop = (say: string, skip = 'false') => (places?.many || places?.texture
        ? `vec3 low_ = ${corner(0, '0')}, high_ = ${corner(1, '0')}; if (!(${skip})) for (int g = 0; g * ${GROUP} < ${count}; g++) { low_ = ${corner(0, 'g + 1')}; high_ = ${corner(1, 'g + 1')}; if (${skip}) continue; for (int i = g * ${GROUP}; i < min(${count}, g * ${GROUP} + ${GROUP}); i++) { ${say} } }`
        : places ? `for (int i = 0; i < ${count}; i++) { ${say} }` : `{ int i = 0; ${say} }`)
    const id = `${float(number * ID_PART)} + float(i) * ${float(ID_PLACE)}`
    const step = float(part.step ?? 0.9), steps = part.steps ?? 80
    return `${places?.texture ? `// How many places the texture has room for, and how many there are: the last of its numbers.
const int ${X}vzRoom = int(float(${X}vzRowsCount - 3) / ${float(places.rows + 2 / GROUP)} + 0.5);
int ${X}vzMany() { return int(texelFetch(${X}vzRows, ivec2((${X}vzRowsCount - 1) % 1024, (${X}vzRowsCount - 1) / 1024), 0).x + 0.5); }
` : ''}${places ? `vec3 ${X}vzTo(vec3 p, int i) { vec4 a = ${row(0)}; return vzUnturn((p - a.xyz) / a.w, ${row(1)}.xyz); }
vec3 ${X}vzIn(vec3 d, int i) { return vzUnturn(d, ${row(1)}.xyz); }
vec3 ${X}vzOut(vec3 d, int i) { return vzTurn(d, ${row(1)}.xyz); }
vec3 ${X}vzFrom(vec3 p, int i) { vec4 a = ${row(0)}; return a.xyz + vzTurn(p, ${row(1)}.xyz) * a.w; }
float ${X}vzScale(int i) { return ${row(0)}.w; }
void ${X}vzSet(int i) { nth = ${places.many ? `int(${row(1)}.w + 0.5)` : 'i'}; ${places.eachOf.map(({ key, size, row: k, from }) => `${X}${key} = ${row(k)}.${'xyzw'.slice(from, from + size)};`).join(' ')} }` : `vec3 ${X}vzTo(vec3 p, int i) { return p; }
vec3 ${X}vzIn(vec3 d, int i) { return d; }
vec3 ${X}vzOut(vec3 d, int i) { return d; }
vec3 ${X}vzFrom(vec3 p, int i) { return p; }
float ${X}vzScale(int i) { return 1.0; }
void ${X}vzSet(int i) { nth = 0; }`}
void ${X}vzMeetOne(Ray r, int i, inout Hit best) {
    if (!vzBall(r, ${ball}, best.t)) return;
    Ray l = Ray(${X}vzTo(r.origin, i), ${X}vzIn(r.direction, i));
    float s = ${X}vzScale(i), a, e;
    if (!inBox(l, ${own[0]}, ${own[1]}, a, e)) return;
    e = min(e, best.t / s);
    if (a >= e) return;
    ${X}vzSet(i);
    away = a + vzFrom / s;
${maps ? `    // One call of the map for the way and for the last steps, so that the program is short.
    float t = a, fine_ = 0.0;
    vec2 m = vec2(0.0);
    int late = 0;
    for (int k = 0; k < ${steps} && t < e && late < 3; k++) {
        vec3 q = l.origin + l.direction * t;
        m = ${found.get('map') === 'vec2' ? `${X}map(q)` : `vec2(${X}map(q), 0.0)`};
        fine_ = max(0.0001, footprint(t + vzFrom / s) * 0.4);
        if (late > 0 || m.x < fine_) late++;
        t += late > 0 ? m.x : m.x * ${step};
    }
    if (t >= e || late == 0 && m.x > fine_ * 8.0) return;
    best = Hit(true, t * s, r.origin + r.direction * (t * s), vec3(0.0), ${id} + clamp(floor(m.y + 0.5), 0.0, 15.0));` : `    Hit h = Hit(false, e, vec3(0.0), vec3(0.0), 0.0);
    if (${X}meet(l, h) && h.t < e) best = Hit(true, h.t * s, r.origin + r.direction * (h.t * s), ${X}vzOut(h.n, i), ${id} + clamp(floor(h.id + 0.5), 0.0, 15.0));`}
}
void ${X}vzMeet(Ray r, inout Hit best) { ${loop(`${X}vzMeetOne(r, i, best);`, '!vzBox(r, low_, high_, best.t)')} }
${maps ? `vec3 ${X}vzNormal(vec3 p, float t, int i) {
    ${X}vzSet(i);
    away = (t + vzFrom) / ${X}vzScale(i);
    vec3 n = vec3(0.0), o = ${X}vzTo(p, i);
    float e = max(0.0003, footprint(t + vzFrom) / ${X}vzScale(i) * 0.75);
    for (int k = min(0, int(size.y)); k < 4; k++) { vec3 w = 0.5773 * (2.0 * vec3((((k + 3) >> 1) & 1), ((k >> 1) & 1), (k & 1)) - 1.0), q = o + w * e; n += w * ${map}; }
    return ${X}vzOut(normalize(n), i);
}
` : ''}float ${X}vzOpenOne(vec3 p, vec3 l, float far, float soft, int i) {
    if (vzPast(p, l, ${ball}, far, soft)) return 1.0;
    float s = ${X}vzScale(i), a, e;
    Ray r = Ray(${X}vzTo(p, i), ${X}vzIn(l, i));
    vec3 low = ${own[0]}, high = ${own[1]}, wide = vec3(soft * max(distance(r.origin, 0.5 * (low + high)), 0.0));
    if (!inBox(r, low - wide, high + wide, a, e)) return 1.0;
    e = min(e, far / s);
    if (a >= e) return 1.0;
    ${X}vzSet(i);
${SHADOW_RAY.test(uncommented(part.glsl)) ? `    return 1.0 - clamp(${X}shadowRay(r, e, soft), 0.0, 1.0);` : maps || found.has('shadowMap') ? `    float least = (e - a) * 0.02, t = a + least * (0.2 + 0.8 * random(8, 5)), o = 1.0;
    for (int k = 0; k < 36 && t < e; k++) {
        vec3 q = r.origin + r.direction * t;
        float d = ${block};
        o = min(o, d / (soft * t + 1e-5));
        if (o < -1.0) return 0.0;
        t += max(abs(d) * 0.85, least);
    }
    return 0.25 * (1.0 + o) * (1.0 + o) * (2.0 - o);` : `    Hit h = Hit(false, e, vec3(0.0), vec3(0.0), 0.0);
    return ${X}meet(r, h) && h.t < e ? 0.0 : 1.0;`}
}
float ${X}vzOpen(vec3 p, vec3 l, float far, float soft) { float o = 1.0; ${loop(`o = min(o, ${X}vzOpenOne(p, l, far, soft, i)); if (o < 0.002) return 0.0;`, 'vzPastBox(p, l, low_, high_, far, soft)')} return o; }
${maps || found.has('shadowMap') ? `float ${X}vzDarkOne(vec3 p, vec3 n, float reach, int i) {
    vec4 b = ${ball};
    if (distance(p, b.xyz) >= b.w + reach) return 0.0;
    vec3 o = ${X}vzTo(p, i), low = ${own[0]}, high = ${own[1]}, m = ${X}vzIn(n, i);
    float far = reach / ${X}vzScale(i), w = 1.0, sum = 0.0;
    if (length(max(max(low - o, o - high), 0.0)) >= far) return 0.0;
    ${X}vzSet(i);
    for (int k = 0; k < 5; k++) { float h = far * (0.03 + (float(k) + random(10, 5)) / 5.0); vec3 q = o + m * h; sum += max(h - ${block}, 0.0) * w / far; w *= 0.72; }
    return sum;
}
float ${X}vzDark(vec3 p, vec3 n, float reach) { float dark = 0.0; ${loop(`dark = max(dark, ${X}vzDarkOne(p, n, reach, i));`, 'length(max(max(low_ - p, p - high_), 0.0)) > reach')} return dark; }
float ${X}vzNear(vec3 p, float most) { ${loop(`vec4 b = ${ball}; if (distance(p, b.xyz) - b.w < most) { vec3 q = ${X}vzTo(p, i), low = ${own[0]}, high = ${own[1]}; float s = ${X}vzScale(i), far = length(max(max(low - q, q - high), 0.0)) * s; if (far < most) { ${X}vzSet(i); most = min(most, max(far, ${block} * s)); } }`, 'length(max(max(low_ - p, p - high_), 0.0)) > most')} return most; }
` : ''}${darks ? `float ${X}vzDarkOne(vec3 p, vec3 n, float reach, int i) {
    vec4 b = ${ball};
    if (distance(p, b.xyz) >= b.w + reach) return 0.0;
    vec3 o = ${X}vzTo(p, i), low = ${own[0]}, high = ${own[1]};
    float far = reach / ${X}vzScale(i);
    if (length(max(max(low - o, o - high), 0.0)) >= far) return 0.0;
    ${X}vzSet(i);
    return ${X}darkNear(o, ${X}vzIn(n, i), far);
}
float ${X}vzDark(vec3 p, vec3 n, float reach) { float dark = 0.0; ${loop(`dark = max(dark, ${X}vzDarkOne(p, n, reach, i));`, 'length(max(max(low_ - p, p - high_), 0.0)) > reach')} return dark; }
` : ''}${found.has('glowOn') ? `vec3 ${X}vzGlow(vec3 p, vec3 n) { vec3 c = vec3(0.0); ${loop(`${X}vzSet(i); ${asks ? `vzWho = ${number}; vzWhich = i; ` : ''}here = p; c += ${X}glowOn(${X}vzTo(p, i), ${X}vzIn(n, i));`)} ${asks ? 'vzWho = -1; ' : ''}return c; }
` : ''}bool ${X}is(Hit h) { return h.found && int(h.id / ${float(ID_PART)}) == ${number}; }`
}

function composer(all: readonly Placed[], world: Placed, has: { lamps: boolean; seen: boolean; asks: boolean; wears: boolean; beyond: boolean }): string {
    const things = all.filter(({ part }) => part.kind === 'thing'), airs = all.filter(({ part, found }) => part.kind === 'air' && found.has('through')), airHas = ({ part }: Placed, hook: keyof typeof OF_AIR) => OF_AIR[hook].test(uncommented(part.glsl)), colored = airs.some((one) => airHas(one, 'clear')), W = world.id, can = (hook: string) => world.found.has(hook), soft = float(world.part.soft ?? 0.02), reach = float(world.part.reach ?? 0.3), lift = float(0.1 * (world.part.reach ?? 0.3))
    const shape = things.filter(({ found }) => found.has('map') || found.has('shadowMap')), dark = things.filter(darkens)
    const foot = can('meet') && can('skin') && shape.length > 0
    const pick = (say: (one: Placed) => string) => things.map((one) => `if (k == ${one.number}) { ${say(one)} }`).join('\n    else ')
    const glows = airs.filter((one) => airHas(one, 'glowOn')).map(({ id }) => `${id}glowOn`)
    const area = can('area'), first = area ? 2 : 1, lights = has.lamps ? `${first} + vzLampAtCount` : String(first)
    return `${things.map((one) => thing(one, has.asks)).join('\n')}
${has.asks ? `// A question from a skin goes back to its thing, because the values of a place are those of the last one that was asked.
void vzBack() { int k = vzWho, i = vzWhich; ${pick(({ id }) => `${id}vzSet(i);`)} }
vec3 vzMineTo(vec3 p) { int k = vzWho, i = vzWhich; ${pick(({ id }) => `p = ${id}vzFrom(p, i);`)} return p; }
vec3 vzMineWay(vec3 d) { int k = vzWho, i = vzWhich; ${pick(({ id }) => `d = ${id}vzOut(d, i);`)} return d; }
float vzMineScale() { int k = vzWho, i = vzWhich; float s = 1.0; ${pick(({ id }) => `s = ${id}vzScale(i);`)} return s; }
` : ''}float open(vec3 p, vec3 l, float far, float soft) { float o = 1.0; ${things.map(({ id }) => `o = min(o, ${id}vzOpen(p, l, far, soft));`).join(' if (o > 0.002) ')} ${has.asks ? 'vzBack(); ' : ''}return o; }
float open(vec3 p, vec3 l) { return open(p, l, 1e3, ${soft}); }
// The thing that hides the most counts, so that many of them together are not black.
float vzLeft(float dark) { return clamp(exp(-1.15 * dark) * 1.02, 0.0, 1.0); }
float contact(vec3 p, vec3 n, float reach) { float dark = 0.0; ${dark.map(({ id }) => `dark = max(dark, ${id}vzDark(p, n, reach));`).join(' ')} ${has.asks ? 'vzBack(); ' : ''}return vzLeft(dark); }
float contact(vec3 p, vec3 n) { return contact(p, n, ${reach}); }
float near(vec3 p) { float d = 1.0; ${shape.map(({ id }) => `d = ${id}vzNear(p, d);`).join(' ')} ${has.asks ? 'vzBack(); ' : ''}return d; }
int vzSlot(Hit h) { return int(mod(h.id, ${float(ID_PART)}) / ${float(ID_PLACE)}); }
int placeOf(Hit h) {
    if (!h.found) return -1;
    int k = int(h.id / ${float(ID_PART)}), i = vzSlot(h);
${things.filter(({ places }) => places?.many).map((one) => `    if (k == ${one.number}) { ${one.id}vzSet(i); return nth; }\n`).join('')}    return i;
}
Hit meetAll(Ray r, float far) {
    Hit best = Hit(false, far, r.origin + r.direction * far, vec3(0.0), -1.0);
${things.map(({ id }) => `    ${id}vzMeet(r, best);\n`).join('')}    if (best.found && dot(best.n, best.n) < 0.5) {
        int k = int(best.id / ${float(ID_PART)}), i = vzSlot(best);
        ${pick(({ id, found }) => (found.has('map') ? `best.n = ${id}vzNormal(best.p, best.t, i);` : ''))}
    }
    return best;
}
Surface vzSkin(inout Hit h, Ray r) {
    Surface s = surface(vec3(0.5), 0.5);
    int k = int(h.id / ${float(ID_PART)}), i = vzSlot(h);
    float own = mod(h.id, ${float(ID_PLACE)});
    vec3 n;
${has.asks ? '    vzWho = k;\n    vzWhich = i;\n' : ''}    here = h.p;
    ${pick((one_) => { const { id, skin } = one_; return  `${id}vzSet(i); ${has.wears ? `vzAway = h.t + vzFrom; vzMirror = ${one_.skin || one_.skins?.length ? '0.75' : '0.5'}; ` : ''}away = (h.t + vzFrom) / ${id}vzScale(i); toEye = ${id}vzIn(-r.direction, i); n = ${id}vzIn(h.n, i); s = ${skin?.id ?? id}skin(${id}vzTo(h.p, i), own, n); h.n = ${id}vzOut(normalize(n), i);` })}
${has.asks ? '    vzWho = -1;\n' : ''}    // A side that looks away from the eye, as a bump can, looks past it.
    h.n = normalize(h.n - min(dot(h.n, -r.direction) - 0.02, 0.0) * -r.direction);
    return s;
}
${foot ? `// How dark it is on the floor at p, from the thing of a hit alone.
float vzFoot(Hit h, vec3 p) { int k = int(h.id / ${float(ID_PART)}), i = vzSlot(h); float dark = 0.0; ${pick(({ id, found }) => (found.has('map') || found.has('shadowMap') ? `dark = ${id}vzDarkOne(p, UP, ${reach}, i);` : ''))} return vzLeft(dark); }
` : ''}// The light that a surface gives back, without its mirror. f is how strong that is, and room how open the place is.
vec3 vzDirect(Surface s, Hit h, Ray r, out vec3 f, out float room) {
    vec3 n = h.n, base = s.color * (1.0 - s.metal), p = h.p + n * (0.0006 + 1.5 * footprint(h.t + vzFrom)), f0 = mix(vec3(0.04), s.color, s.metal);
    float m_ = 1.0 - clamp(dot(n, -r.direction), 0.0, 1.0), m2 = m_ * m_;
    f = f0 + (max(vec3(1.0 - s.rough), f0) - f0) * m2 * m2 * m_;
    base *= 1.0 - f;
    room = contact(h.p, n);
    vec3 c = s.glow + base * (${W}fill(h.p, n) * room${can('lamps') ? ` + ${W}lamps(h.p, n)` : ''});
${[...things.filter(({ found }) => found.has('glowOn')).map(({ id }) => `${id}vzGlow`), ...(glows.length > 1 ? [] : glows)].map((call) => `    c += base * ${call}(h.p, n);\n`).join('')}${glows.length > 1 ? `    // Airs that take light away: each one takes it from what the ones before it have left of the sun, and then of the room.
    vec3 g_, s_, day_ = ${W}sun(h.p) * max(dot(n, ${W}toSun(h.p)), 0.0), low_ = max(${W}fill(h.p, n) * room, 1e-5), sunLeft_ = vec3(1.0), roomLeft_ = vec3(1.0);
    bool asked_ = false;
${glows.map((call) => `    g_ = ${call}(h.p, n); c += base * max(g_, 0.0); g_ = min(g_, 0.0);
    if (g_.r + g_.g + g_.b < 0.0) { if (!asked_) { asked_ = true; day_ *= open(p, ${W}toSun(h.p)); } s_ = max(g_, -day_); sunLeft_ *= 1.0 + s_ / max(day_, 1e-5); roomLeft_ *= max(1.0 + (g_ - s_) / low_, 0.0); }
`).join('')}    c += base * (day_ * (sunLeft_ - 1.0) + low_ * (roomLeft_ - 1.0));
` : ''}    // The sun${area ? ', the window' : ''}${has.lamps ? ' and the lamps' : ''}, with one call for the shadows of all.
    for (int i = 0; i < ${lights}; i++) {
        vec3 to = vec3(0.0, 0.0, 1.0), give;
        float far = 1e3, soft = ${soft};
        if (i == 0) { to = ${W}toSun(h.p); give = shade(s, h, r, to, ${W}sun(h.p)); }
${area ? `        else if (i == 1) give = base * ${W}area(h.p, n, to, far, soft);\n` : ''}${has.lamps ? `        else {
            vec4 at_ = vzLampAt[i - ${first}], light_ = vzLampLight[i - ${first}];
            give = lamp(s, h, r, at_.xyz, light_.rgb, light_.w);
            to = at_.xyz - h.p;
            far = length(to);
            to /= far;
            soft = max(at_.w / far, 0.01);
            far = max(far - at_.w, 0.001);
        }
` : ''}        if (max(give.r, max(give.g, give.b)) < 0.002) continue;
        c += give * open(p, to, far, soft);
    }
    return c;
}
Surface vzLast = Surface(vec3(0.0), 1.0, 0.0, vec3(0.0));
vec3 vzLastN = vec3(0.0);
float vzLastT = -1.0;
${colored ? `// What is left of each color of the light behind the air.
vec3 vzClear = vec3(1.0);
` : ''}vec4 through(Ray r, float t) {
    vec4 sum = vec4(0.0, 0.0, 0.0, 1.0), a;
${colored ? `    vzClear = vec3(1.0);
${airs.map((one) => `    a = ${one.id}through(r, t); sum.rgb += vzClear * a.rgb; vzClear *= ${airHas(one, 'clear') ? `${one.id}clear(r, t)` : 'a.a'};\n`).join('')}    sum.a = dot(vzClear, vec3(0.2126, 0.7152, 0.0722));
` : airs.map(({ id }) => `    a = ${id}through(r, t); sum = vec4(sum.rgb + sum.a * a.rgb, sum.a * a.a);\n`).join('')}    return sum;
}${has.beyond ? `
// A color as it is seen through all air.
vec3 beyond(Ray r, float t, vec3 c) { vec4 a = through(r, t); return c * ${colored ? 'vzClear' : 'a.a'} + a.rgb; }` : ''}
// What a ray sees, and what is in the mirror of that. With a hit that is given, only the light of that.
vec3 vzPath(Ray r, Hit given, bool is_) {
    vec3 sum = vec3(0.0), carry = vec3(1.0), less = vec3(0.0);
    for (int depth = 0; depth < 2; depth++) {
        bool first_ = depth == 0;
        ${has.wears ? 'float fade_ = 1.0;\n        ' : ''}float t = ${can('meet') ? `first_ && !is_ ? ${W}meet(r) : -1.0` : '-1.0'}, shine = 0.0, room = 1.0;
        Hit h = given;
        if (!first_ || !is_) h = meetAll(r, t > 0.0 ? t : 1e4);
        bool thing_ = h.found;
        bool miss = !thing_ && t <= 0.0;
        if (miss && !first_) break;
        // What is seen of the world: by the eye, or in the mirror of what the ray meets. With one call of it, the program is short.
        vec3 c = vec3(0.0), f = vec3(0.0), m = r.direction, from = r.origin, in_;
        float rough = 0.0;
        Surface s = surface(vec3(0.02), 0.1);
        bool lit_ = !miss;
        if (thing_) {
            s = vzSkin(h, r);
            // In a mirror, a highlight is wide, because few rays would meet a narrow one.
            if (!first_) s.rough = max(s.rough, 0.45);
        }
${can('meet') ? `        else if (!miss) {
            h = Hit(true, t, r.origin + r.direction * t, UP, -1.0);
${can('skin') ? `            away = t;
            ${has.wears ? `vzAway = t;
            vzMirror = ${world.skins?.length ? '0.75' : '0.5'};
            ` : ''}toEye = -r.direction;
            here = h.p;
            s = ${W}skin(h.p, t, h.n);
            h.n = normalize(h.n);
` : `            lit_ = false;
`}        }
` : ''}        if (!miss) from = h.p + h.n * (0.0006 + 1.5 * footprint(h.t + vzFrom));
        if (lit_) {
            c = vzDirect(s, h, r, f, room);
            m = reflect(r.direction, h.n);
            rough = s.rough;
        }
${can('ground') ? `        else if (!miss) {
            c = ${W}ground(r, t, open(from, ${W}toSun(h.p)), m, shine);
            m = normalize(m);
            f = vec3(shine);
            rough = 0.02;
        }
` : ''}        in_ = ${W}env(miss ? r.origin : h.p, m, rough);
        if (miss) { sum = in_; vzLastT = -1.0; break; }
${foot ? `        // A thing that stands on the floor has its own dark foot in its mirror. Without it, its lowest edge is a bright line. The floor is what is
        // right under it, as a plane, so that a wall beside it is none. What is far from it, or stands on another thing, fades out.
        float down_ = -dot(m, UP), strong_ = max(f.r, max(f.g, f.b));
        if (first_ && thing_ && down_ > 0.0 && strong_ > 0.042 && max(1.0 - rough, strong_) > 0.12) {
            float high_ = ${W}meet(Ray(h.p + UP * ${lift}, -UP)), way_ = max(high_ - ${lift}, 0.0) / down_;
            float much_ = high_ > 0.0 ? smoothstep(${reach}, 0.4 * ${reach}, way_) * smoothstep(0.0, 0.15, down_) * smoothstep(0.042, 0.07, strong_) * smoothstep(0.12, 0.2, max(1.0 - rough, strong_)) : 0.0;
            if (much_ > 0.0) in_ *= mix(1.0, vzFoot(h, h.p + m * way_), much_);
        }
` : ''}        if (lit_) {
            in_ *= mix(1.0, room, 0.7 * rough + 0.2);
            if (rough < ${has.wears ? 'vzMirror' : '0.5'} && max(f.r, max(f.g, f.b)) > 0.06) { shine = 1.0; m = glossy(r.direction, h.n, rough, 3); }${has.wears ? '\n            fade_ = vzMirror > 0.5 ? smoothstep(0.75, 0.55, rough) : 1.0;' : ''}
            // A tiny mirror of the sun in a mirror is a speck that boils.
            if (!first_) c *= min(1.0, 1.6 / max(max(c.r, max(c.g, c.b)), 1e-4));
        }
        c += in_ * f;
        if (first_) { vzLast = s; vzLastN = h.n; vzLastT = h.t; }
${can('air') ? `        vec4 a = vec4(0.0, 0.0, 0.0, 1.0);
        if (!(first_ && is_)) a = ${W}air(r, h.t);
        sum += carry * (a.rgb + a.a * c - less);
        carry *= a.a * f${has.wears ? ' * fade_' : ''};
` : `        sum += carry * (c - less);
        carry *= f${has.wears ? ' * fade_' : ''};
`}        // The mirror has the world in it. Where a thing is there, it has the thing in place of the world.
        if (!first_ || shine < 0.004) break;
        less = in_;
        vzFrom = h.t;
        r = Ray(from, m);
    }
    vzFrom = 0.0;
    return sum;
}
vec3 lit(Hit h, Ray r) { return vzPath(r, h, true); }
// The picture of all parts: what a ray of the camera sees.
vec3 see(Ray r) {
    vec3 c = vzPath(r, Hit(false, 1e4, vec3(0.0), vec3(0.0), -1.0), false);
${airs.length > 0 ? '    vec4 a = through(r, vzLastT > 0.0 ? vzLastT : 1e4);\n    c = c * ' + (colored ? 'vzClear' : 'a.a') + ' + a.rgb;\n' : ''}${has.seen ? `    seen(Hit(vzLastT > 0.0, vzLastT, r.origin + r.direction * vzLastT, vzLastN, 0.0), vzLast${airs.length > 0 ? ', a.a' : ''});\n` : ''}    return c;
}`
}
