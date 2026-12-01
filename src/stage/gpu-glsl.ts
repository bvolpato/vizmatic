/** The GLSL that an author of a picture always has, and the messages for GLSL that does not compile. */
import { GLSL_LIBRARY, type GlslCall, type GlslPart } from './gpu-glsl-library'
import { GpuPictureError, NOISE_GLSL, SCREEN_GLSL } from './gpu-picture'

/** What each shader of a picture starts with: the numbers of the picture, the sample and the camera. */
export const SHADER_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;
uniform highp sampler2D vz_grain;
uniform vec3 vz_toX, vz_toY;
uniform vec2 vz_size;
uniform float vz_tall, vz_scale, vz_time, vz_many;
uniform vec4 vz_random;
uniform vec2 vz_lensAt;
uniform ivec2 vz_start;
uniform vec3 vz_eye, vz_right, vz_upward, vz_forward;
uniform float vz_lens, vz_focus, vz_open;
uniform vec2 vz_center;
uniform mat3 vz_toPixel;
vec2 vz_pixel;
vec3 vz_shift = vec3(0.0);
`

/** What a name of the library is in its code. */
const inside = ({ name, inside: own }: GlslPart) => own ?? `vz_${name}`

/** How the library calls the functions of an author. */
const CALLS: Record<GlslCall, { ahead: string; returns: readonly string[]; say: string; behind: (returns: string) => string }> = {
    map: {
        ahead: 'float vz_scene(vec3 p);\nfloat vz_sceneId(vec3 p);\n', returns: ['float', 'vec2'], say: 'the distance of the scene. Write float map(vec3 p) { return ...; }',
        behind: (returns) => `float vz_scene(vec3 p) { return map(p)${returns === 'vec2' ? '.x' : ''}; }\nfloat vz_sceneId(vec3 p) { return ${returns === 'vec2' ? 'map(p).y' : '0.0'}; }\n`,
    },
    land: { ahead: 'float vz_landAt(vec2 p);\n', returns: ['float'], say: 'the height of the land. Write float land(vec2 p) { return ...; }', behind: () => 'float vz_landAt(vec2 p) { return land(p); }\n' },
    air: { ahead: 'float vz_airAt(vec3 p);\n', returns: ['float'], say: 'how thick the air is. Write float air(vec3 p) { return ...; }', behind: () => 'float vz_airAt(vec3 p) { return air(p); }\n' },
    shadowMap: { ahead: 'float vz_shadowScene(vec3 p);\n', returns: ['float'], say: 'a map for shadows. Write float shadowMap(vec3 p) { return ...; }', behind: () => 'float vz_shadowScene(vec3 p) { return shadowMap(p); }\n' },
    airLight: { ahead: 'vec3 vz_airLightAt(vec3 p);\n', returns: ['vec3'], say: 'the light in the air. Write vec3 airLight(vec3 p) { return ...; }', behind: () => 'vec3 vz_airLightAt(vec3 p) { return airLight(p); }\n' },
}

/** A text with blanks where its comments are. Each letter stays at its place. */
export const uncommented = (text: string): string => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (found) => found.replace(/[^\n]/g, ' '))

const DECLARED = /^[ \t]*uniform\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+([\w\s,[\]]+);/gm
/** The names of a declaration, such as `a, b[3]`. */
const namesOf = (list: string): string[] => list.split(',').map((one) => one.replace(/\[[^\]]*\]/g, '').trim())
/** Uniforms that the library gives, for a text that declares them. */
const GIVEN = ['time', 'size', 'iTime', 'iResolution']

/** The uniforms that a text declares and the library does not give. */
export const uniformsOf = (text: string): string[] => [...uncommented(text).matchAll(DECLARED)].flatMap(([, list]) => namesOf(list!)).filter((name) => !GIVEN.includes(name))

/** The text of an author without what the library says before it. Each line stays on its line. */
function cleaned(text: string, own: readonly string[]): string {
    const known = new Set([...own, ...GIVEN])
    return text.replace(/^[ \t]*#version[^\n]*/gm, '').replace(/^[ \t]*precision\s+\w+\s+\w+\s*;/gm, '').replace(/^[ \t]*(?:layout\s*\([^)]*\)\s*)?out\s+vec4\s+\w+\s*;/gm, '')
        .replace(DECLARED, (found, list: string) => (namesOf(list).every((name) => known.has(name)) ? found.replace(/[^\n]/g, '') : found))
}

const BY_INSIDE = new Map(GLSL_LIBRARY.map((one) => [inside(one), one]))
// A struct of the library comes with each function that uses it.
for (const name of ['Ray', 'Hit', 'Surface', 'Window']) BY_INSIDE.set(`vz_${name}`, GLSL_LIBRARY.find((one) => one.name === name)!)

/** Functions of GLSL ES 3.00. */
export const GLSL_FUNCTIONS: ReadonlySet<string> = new Set(`radians degrees sin cos tan asin acos atan sinh cosh tanh asinh acosh atanh pow exp log exp2 log2 sqrt inversesqrt abs sign floor trunc round roundEven ceil fract mod modf min max
    clamp mix step smoothstep isnan isinf floatBitsToInt floatBitsToUint intBitsToFloat uintBitsToFloat packSnorm2x16 unpackSnorm2x16 packUnorm2x16 unpackUnorm2x16 packHalf2x16 unpackHalf2x16 length distance dot cross normalize
    faceforward reflect refract matrixCompMult outerProduct transpose determinant inverse lessThan lessThanEqual greaterThan greaterThanEqual equal notEqual any all not textureSize texture textureProj textureLod textureOffset texelFetch
    texelFetchOffset textureProjOffset textureLodOffset textureProjLod textureProjLodOffset textureGrad textureGradOffset textureProjGrad textureProjGradOffset dFdx dFdy fwidth`.split(/\s+/))

/** A part of the library that reads the time of the film, also where the author does not. */
const TIMED = GLSL_LIBRARY.filter(({ code }) => /\bvz_time\b/.test(code)).map(({ name }) => name)
const TIME = new RegExp(`\\b(time|iTime|${TIMED.join('|')})\\b`)
/** The picture of a text is another one at each time. */
export const readsTime = (text: string): boolean => TIME.test(text)

const FUNCTION = /(?:^|[;}\n])\s*(?:(?:highp|mediump|lowp)\s+)?([A-Za-z_]\w*)(?:\s*\[\w*\])?\s+([A-Za-z_]\w*)\s*\(([^()]*)\)\s*\{/g

/** The functions that a text defines: their names and what they return. */
export function functionsOf(text: string): Map<string, string> {
    const out = new Map<string, string>()
    for (const [, type, name] of uncommented(text).matchAll(FUNCTION)) if (!['return', 'else'].includes(type!)) out.set(name!, type!)
    return out
}

/** The function of a text that a place is in. */
export function functionAt(text: string, place: number): string | null {
    let name: string | null = null
    for (const found of uncommented(text).matchAll(FUNCTION)) {
        if (found.index > place) break
        if (!['return', 'else'].includes(found[1]!)) name = found[2]!
    }
    return name
}

/** What a function of a text takes, such as `['Ray ray']`. */
export function argumentsOf(text: string, name: string): readonly string[] {
    for (const [, , found, list] of uncommented(text).matchAll(FUNCTION)) if (found === name) return list!.split(',').map((one) => one.trim()).filter((one) => one !== '' && one !== 'void')
    return []
}

/** What a vertex shader would give to a text, which a picture does not have. */
export const inputsOf = (text: string): string[] => [...uncommented(text).matchAll(/^[ \t]*(?:(?:flat|smooth|centroid)\s+)?(?:varying|in)\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+(\w+)\s*;/gm)].map(([, name]) => name!)

/** What a text declares outside of its functions, with no values. */
function globals(text: string): string {
    let rest = text.replace(/^[ \t]*#.*$/gm, '')
    for (let before = ''; before !== rest;) rest = (before = rest).replace(/\([^(){}[\]]*\)|\[[^(){}[\]]*\]/g, ' ').replace(/\{[^(){}[\]]*\}/g, ' ; ')
    return rest.replace(/=[^,;]*/g, ' ')
}

/** The names that a text has at its top: functions, structs, macros, constants and variables. */
export function topNames(text: string): Set<string> {
    const plain = uncommented(text), out = new Set(functionsOf(text).keys())
    for (const [, name] of plain.matchAll(/(?:\bstruct\s+|^[ \t]*#[ \t]*define[ \t]+)(\w+)/gm)) out.add(name!)
    for (const one of globals(plain.replace(/\\\n/g, ' ')).split(';')) {
        const [, type, list] = /^\s*(?:const\s+)?(?:(?:highp|mediump|lowp)\s+)?(\w+)\s+([^]+)$/.exec(one) ?? []
        if (type && !['struct', 'precision', 'uniform', 'return'].includes(type)) for (const name of list!.split(',')) if (/^\s*\w+\s*$/.test(name)) out.add(name.trim())
    }
    return out
}

/** The fields of the structs of a text, with the name of the struct, and where each is. */
export function fieldsOf(text: string): { field: string; struct: string; at: number }[] {
    const plain = uncommented(text).replace(/^[ \t]*#.*$/gm, (line) => ' '.repeat(line.length))
    return [...plain.matchAll(/\bstruct\b\s*(\w*)\s*\{([^}]*)\}/g)].flatMap((found) => {
        const start = found.index + found[0].indexOf('{') + 1
        // A declaration is a type, and then names with a comma between them.
        return [...found[2]!.matchAll(/(?<=^|;)(\s*(?:(?:highp|mediump|lowp)\s+)?\w+(?:\s*\[[^\]]*\])?\s)([^;]*)/g)].flatMap((one) => [...one[2]!.replace(/\[[^\]]*\]/g, (size) => ' '.repeat(size.length)).matchAll(/\w+/g)].map((name) => ({ field: name[0], struct: found[1]!, at: start + one.index + one[1]!.length + name.index })))
    })
}

/** A text where names are other ones. A field, such as that of `s.color` and of the struct itself, keeps its name. */
export function renamed(text: string, names: ReadonlyMap<string, string>): string {
    const fields = new Set(fieldsOf(text).map(({ at }) => at))
    return text.replace(/(?<!\w|\.[ \t]*)[A-Za-z_]\w*/g, (word, at: number) => (fields.has(at) ? word : names.get(word) ?? word))
}

/** The words that a text has outside of its comments. */
export const wordsIn = (text: string): Set<string> => new Set(uncommented(text).match(/(?<!\w|\.[ \t]*)[A-Za-z_]\w*/g) ?? [])

/** What each function of a text calls, by its name. Functions with one name are one. */
export function callsOf(text: string): Map<string, string[]> {
    const plain = uncommented(text), out = new Map<string, string[]>()
    for (const found of plain.matchAll(FUNCTION)) {
        const start = found.index + found[0].length
        let depth = 1, end = start
        while (end < plain.length && depth > 0) { const c = plain[end++]; depth += c === '{' ? 1 : c === '}' ? -1 : 0 }
        out.set(found[2]!, [...out.get(found[2]!) ?? [], ...[...plain.slice(start, end).matchAll(/(?<!\w|\.[ \t]*)([A-Za-z_]\w*)\s*\(/g)].map(([, name]) => name!)])
    }
    return out
}

/** The arguments of each function of a text that has a name. */
export const formsIn = (text: string, name: string): string[][] => [...uncommented(text).matchAll(FUNCTION)].filter(([, , found]) => found === name).map(([, , , list]) => list!.split(',').map((one) => one.trim().replace(/^(?:const\s+|in\s+)*/, '').split(/\s+/)[0]!).filter((one) => one !== '' && one !== 'void'))

/** The parts of the library that are no functions. */
const THINGS = new Set(['time', 'size', 'eye', 'focus', 'aperture', 'pixel', 'UP', 'Ray', 'Hit', 'Surface', 'Window'])

/** The parts of the library that a text uses, and the text itself. `before` goes before the text and `after` behind it. */
export function glslFor(text: string, options: { who: string; up: 'y' | 'z'; own?: readonly string[] }): { before: string; names: string; author: string; after: string } {
    const author = cleaned(text, options.own ?? []), plain = uncommented(author), used = new Set(plain.match(/[A-Za-z_]\w*/g) ?? [])
    const defined = functionsOf(author), own = new Set([...options.own ?? [], ...defined.keys()])
    for (const [, name] of plain.matchAll(/(?:\bstruct\s+|^[ \t]*#[ \t]*define[ \t]+)(\w+)/gm)) own.add(name!)
    for (const [name] of globals(plain).matchAll(/\b(?:focus|aperture)\b/g)) own.add(name)
    // A word behind a type is a name. A first word is the type, as in `Window day()`.
    for (const one of globals(plain).split(';')) if (/^\s*(?:const\s+)?(?:(?:highp|mediump|lowp)\s+)?\w+\b[^]*\bWindow\b/.test(one.replace(/^(\s*(?:const\s+)?)Window\b/, '$1_'))) own.add('Window')
    // A variable, a parameter or a field can have the name of a function. A macro can call one.
    const macros = new Set([...plain.matchAll(/^[ \t]*#[ \t]*define[ \t]+\w+(.*)$/gm)].map(([, body]) => /\w*$/.exec(body!.replace(/^\([^()]*\)/, '').trim())![0]))
    const called = (name: string) => THINGS.has(name) || new RegExp(`\\b${name}\\s*\\(`).test(plain) || macros.has(name)
    const wanted = GLSL_LIBRARY.filter(({ name, hidden }) => !hidden && used.has(name) && !own.has(name) && called(name))
    const needed = new Set<GlslPart>()
    const take = (one: GlslPart): void => {
        if (needed.has(one)) return
        needed.add(one)
        for (const [name] of one.code.matchAll(/\bvz_\w+/g)) {
            const other = BY_INSIDE.get(name === 'vz_way' ? 'vz_bits' : name)
            if (other && other !== one) take(other)
        }
    }
    for (const one of wanted) take(one)
    take(BY_INSIDE.get('vz_ray')!)
    // Shadows go through the map that an author has for them.
    const takes = argumentsOf(author, 'shadowMap'), simpler = defined.get('shadowMap') === 'float' && takes.length === 1 && /^(?:const\s+|in\s+)*(?:(?:highp|mediump|lowp)\s+)?vec3\s+\w+$/.test(takes[0]!)
    const inShadow = ({ shadows }: GlslPart) => simpler && (shadows === 'first' || shadows === 'last' && !defined.has('map'))
    const callsOf = (one: GlslPart): readonly GlslCall[] => (inShadow(one) ? ['shadowMap'] : one.calls ?? [])
    const parts = GLSL_LIBRARY.filter((one) => needed.has(one)), calls = [...new Set(parts.flatMap(callsOf))]
    for (const call of calls) {
        const returns = defined.get(call), { returns: right, say } = CALLS[call]
        if (returns === undefined || !right.includes(returns)) throw new GpuPictureError(`${options.who}: the GLSL calls ${wanted.filter((one) => callsOf(one).includes(call)).map(({ name }) => name).join(', ') || 'a function'}, which needs ${say}${returns === undefined ? '' : `, and not ${returns} ${call}`}`)
    }
    const ahead = calls.map((call) => CALLS[call].ahead).join(''), behind = calls.map((call) => CALLS[call].behind(defined.get(call)!)).join('')
    return {
        before: `${NOISE_GLSL}${SCREEN_GLSL}const vec3 vz_UP = vec3(0.0, ${options.up === 'y' ? '1.0, 0.0' : '0.0, 1.0'});\n${ahead}${parts.map((one) => (inShadow(one) ? one.code.replaceAll('vz_scene', 'vz_shadowScene') : one.code)).join('')}`,
        names: wanted.map((one) => `#define ${one.name} ${inside(one)}\n`).join(''),
        author,
        after: `${wanted.map(({ name }) => `#undef ${name}\n`).join('')}${behind}`,
    }
}

// ── Messages ────────────────────────────────────────────────────────────────

/** Is one letter of a name wrong, or are two in the wrong order? */
function near(a: string, b: string): boolean {
    if (a === b || Math.abs(a.length - b.length) > 2) return false
    const x = a.toLowerCase(), y = b.toLowerCase(), rows = [Array.from({ length: y.length + 1 }, (_, i) => i)]
    for (let i = 1; i <= x.length; i++) {
        const row = [i]
        for (let j = 1; j <= y.length; j++) {
            const same = x[i - 1] === y[j - 1] ? 0 : 1
            let least = Math.min(row[j - 1]! + 1, rows[i - 1]![j]! + 1, rows[i - 1]![j - 1]! + same)
            if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) least = Math.min(least, rows[i - 2]![j - 2]! + 1)
            row.push(least)
        }
        rows.push(row)
    }
    return rows[x.length]![y.length]! <= Math.max(1, Math.floor(x.length / 4))
}

const WHOLE = 'GLSL does not turn a whole number into a float: write 2.0 and not 2'

/** What other GLSL, HLSL and Shadertoy call things, and what they are here. */
const ELSEWHERE: Readonly<Record<string, string>> = {
    gl_FragColor: 'Return the color: vec4 paint(vec2 at) { return vec4(1.0); }', fragColor: 'Return the color: vec4 paint(vec2 at) { return vec4(1.0); }',
    iResolution: 'The size of the picture is size, in stage units', u_resolution: 'The size of the picture is size, in stage units', resolution: 'The size of the picture is size, in stage units',
    iTime: 'The time is time, in seconds', u_time: 'The time is time, in seconds', iGlobalTime: 'The time is time, in seconds', iMouse: 'A film has no mouse. Give a uniform that moves', iFrame: 'Use time, in seconds', iChannel0: 'Give a texture, and call it as a function: textures: { page: ... } is vec4 page(vec2 at)',
    vUv: 'From 0 to 1, the place is at / size + 0.5', fragCoord: 'The place is at, in stage units from the middle of the picture',
    texture2D: 'A texture of the picture is a function with its name: page(at)', tex2D: 'A texture of the picture is a function with its name: page(at)', sampler2D: 'Give the texture in textures, and call it as a function with its name: page(at)',
    saturate: 'Write clamp(x, 0.0, 1.0)', lerp: 'It is mix', frac: 'It is fract', fmod: 'It is mod', atan2: 'It is atan(y, x)', mul: 'Write a * b', ddx: 'It is dFdx', ddy: 'It is dFdy', rsqrt: 'It is inversesqrt',
    float2: 'It is vec2', float3: 'It is vec3', float4: 'It is vec4', half: 'It is float', varying: 'A picture has no vertex shader. From 0 to 1, the place is at / size + 0.5', attribute: 'A picture has no vertex shader',
}

/** The arguments of the first call of a function in a line. */
function callOf(line: string, name: string): string[] | null {
    const start = new RegExp(`(?<![\\w.])${name}\\s*\\(`).exec(line)
    if (!start) return null
    const out: string[] = []
    let depth = 0, from = start.index + start[0].length
    for (let i = from; i < line.length; i++) {
        const c = line[i]!
        if (c === '(' || c === '[') depth++
        else if ((c === ')' || c === ']') && depth > 0) depth--
        else if (c === ')' || (c === ',' && depth === 0)) {
            out.push(line.slice(from, i).trim())
            from = i + 1
            if (c === ')') return out
        }
    }
    return [...out, line.slice(from).trim()]
}

/** The types of the arguments of each form of a function. */
function formsOf(code: string, name: string): string[][] {
    return [...code.matchAll(new RegExp(`\\b${name}\\s*\\(([^()]*)\\)\\s*\\{`, 'g'))].map(([, list]) => list!.split(',').map((one) => one.trim().replace(/^(?:const\s+)?(?:in|out|inout)\s+/, '').split(/\s+/)[0]!).filter((one) => one !== '' && one !== 'void'))
}

/** A number that is whole where a float is needed, or the other way around. */
function wrongNumber(token: string, line: string, author: string): string {
    const given = callOf(line, token), library = GLSL_LIBRARY.find(({ name }) => name === token)
    if (!given) return ''
    const whole = (text: string) => /^[-+]?\d+$/.test(text), float = (text: string) => /^[-+]?(\d+\.\d*|\.\d+)f?$/.test(text)
    const forms = (library ? formsOf(GLSL_LIBRARY.map(({ code }) => code).join(''), inside(library)) : GLSL_FUNCTIONS.has(token) ? [given.map(() => 'float')] : formsOf(author, token)).filter((form) => form.length === given.length)
    for (const form of forms) for (const [i, text] of given.entries()) if (form[i] === 'int' && float(text)) return `It takes a whole number: write ${parseInt(text, 10)} and not ${text}`
    return forms.some((form) => given.some((text, i) => form[i] !== 'int' && whole(text))) ? WHOLE : ''
}

/** A text that is in a program with others, such as a part. Its number is in the log of the compiler. Its names have a prefix there. */
export interface GlslSource { readonly file: number; readonly name: string; readonly prefix: string; readonly text: string }

/** How much of something each part has, for a message: the names that have it, with how much. */
export function bySource(names: readonly (readonly [name: string, much: number])[], sources: readonly GlslSource[]): string {
    const count = new Map<string, number>()
    for (const [name, much] of names) {
        const owner = sources.find(({ prefix }) => prefix && name.startsWith(prefix))?.name || 'the film'
        count.set(owner, (count.get(owner) ?? 0) + much)
    }
    return [...count].sort((a, b) => b[1] - a[1]).map(([name, n]) => `${name} ${n}`).join(', ')
}

interface Names { readonly sources?: readonly GlslSource[]; readonly uniforms?: readonly { name: string; type?: string; list?: number }[]; readonly textures?: readonly { name: string; kind?: string }[]; readonly points?: readonly { name: string }[] }

function hintFor(message: string, token: string, line: string, names: readonly string[], author: string, own: Names): string {
    if (/ternary operator is not allowed for structures/.test(message)) return 'GLSL has no a ? b : c for a Ray, a Hit, a Surface or a Window: write if (...) x = a; else x = b;'
    if (/cannot convert from '(const )?(highp |mediump |lowp )?int' to '(highp |mediump |lowp )?float'|wrong operand types/.test(message) && /int'/.test(message)) return WHOLE
    const known = /no matching overloaded function/.test(message), wrong = known ? wrongNumber(token, line, author) : ''
    if (wrong) return wrong
    const other = Object.hasOwn(ELSEWHERE, token) && !functionsOf(author).has(token) ? ELSEWHERE[token]! : ''
    if (other && /undeclared identifier|no matching overloaded function|reserved word|syntax error/.test(message)) return other
    if (known && own.points?.some(({ name }) => name === token)) return `${token} is the picture of your points here: vec3 ${token}(vec2 at). Give the points another name to call the function of the library`
    const texture = own.textures?.find(({ name }) => name === token)
    if (texture?.kind === 'words' && (known || /arguments for macro/.test(message))) return `${token} is a sheet of words: float ${token}(int i, vec2 at), where i is the number of the word`
    if (known && texture) return `${token} is your texture here`
    const library = GLSL_LIBRARY.filter(({ name, hidden }) => name === token && !hidden)
    if (known && library.length > 0 && !functionsOf(author).has(token)) return `The library has: ${library.map(({ usage }) => usage).join('; ')}`
    if (known && GLSL_FUNCTIONS.has(token)) return `No form of ${token} takes these types`
    const vector = /undeclared identifier/.test(message) && token.endsWith('Count') ? own.uniforms?.find(({ name }) => `${name}Count` === token) : undefined
    if (vector) return vector.type?.startsWith('vec') && vector.list === 0 ? `${vector.name} is a ${vector.type}, because a list of 2, 3 or 4 numbers is a vector. Give new Float32Array([...]) for a list of floats` : `${vector.name} is no list`
    if (known || /undeclared identifier/.test(message)) {
        const close = names.filter((name) => near(token, name))
        if (close.length > 0) return `Is it ${close.slice(0, 3).join(' or ')}?`
        return known ? `No function ${token} takes these arguments. A function must come before the place that calls it` : `Give it as a uniform: uniforms: { ${token}: 1 }, or write it before this line`
    }
    if (/no such field in structure|illegal vector field/.test(message)) return `A Ray has origin and direction. A Hit has found, t, p, n and id. A Surface has color, rough, metal and glow. A Window has at, x, y, color, panes and bar`
    if (/redefinition|already has a body|redeclared|redefined/i.test(message)) return 'The name is in use. Give it another one'
    if (/syntax error/.test(message)) {
        if (/[^\x00-\x7f]/.test(line.replace(/\/\/.*/, ''))) return 'A name in GLSL has the letters a to z, digits and _ only'
        if (/\]\s*=\s*\{/.test(line)) return 'GLSL has no { } for a list: write float[3](0.1, 0.2, 0.3)'
        return 'Is there a ; at the end of the line before it?'
    }
    if (/constructor/.test(message) && /0x[0-9a-f]{6}/i.test(line)) return `A color of the screen is fromScreen(vec3(1.0, 0.5, 0.0)), or a uniform: uniforms: { tint: '#ff8000' }`
    return ''
}

/** The error for GLSL of an author that does not compile: each line of the log with the line of the author. */
export function authorError(who: string, log: string, author: string, names: Names = {}): GpuPictureError {
    const shown: string[] = [], told = new Set<string>()
    const own = [...names.uniforms ?? [], ...names.textures ?? [], ...names.points ?? []].map(({ name }) => name)
    const known = [...own, ...functionsOf(author).keys(), ...GLSL_LIBRARY.filter(({ hidden }) => !hidden).map(({ name }) => name)]
    const sources: readonly GlslSource[] = names.sources ?? [{ file: 1, name: '', prefix: '', text: author }]
    for (const found of log.split('\n')) {
        const match = /^ERROR:\s*(\d+):(\d+):\s*(?:'([^']*)'\s*:\s*)?(.*)$/.exec(found.replace(/\0/g, ''))
        if (!match || shown.length >= 4) continue
        const [, file, at, rawToken, rawMessage] = match, line = Number(at), source = sources.find((one) => one.file === Number(file))
        const clean = (value: string) => value.replace(/\bvz_(get_)?/g, '').replace(source?.prefix ? new RegExp(`\\b${source.prefix}`, 'g') : /(?!)/, '')
        const token = clean(rawToken ?? ''), message = clean(rawMessage ?? '').trim()
        if (!source) {
            shown.push(`  ${token ? `${token}: ` : ''}${message}`)
            continue
        }
        // One error makes others on its line.
        if (told.has(`${file}:${line}`)) continue
        told.add(`${file}:${line}`)
        const lines = source.text.split('\n')
        const around = [line - 1, line, line + 1].filter((n) => n >= 1 && n <= lines.length).map((n) => `  ${n === line ? '>' : ' '} ${String(n).padStart(4)} | ${lines[n - 1]}`)
        const short = <T extends { name: string }>(list: readonly T[] = []): T[] => list.map((one) => (source.prefix && one.name.startsWith(source.prefix) ? { ...one, name: one.name.slice(source.prefix.length) } : one))
        const hint = hintFor(message, token, lines[line - 1] ?? '', source.prefix ? [...known.filter((name) => name.startsWith(source.prefix)).map((name) => name.slice(source.prefix.length)), ...known] : known, source.text, { uniforms: short(names.uniforms), textures: short(names.textures), points: short(names.points) })
        shown.push(`  ${source.name ? `${source.name}, ` : ''}line ${line}: ${token ? `${token}: ` : ''}${message}${hint ? `. ${hint}` : ''}\n${around.join('\n')}`)
    }
    if (told.size === 0) for (const { name, text } of sources) {
        const many = (what: string) => uncommented(text).split(what).length - 1
        if (many('{') !== many('}')) shown.unshift(`  ${name || 'It'} has ${many('{')} { and ${many('}')} }`)
    }
    return new GpuPictureError(`${who}: the GLSL does not compile.\n${shown.join('\n') || log}`)
}
