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
    airLight: { ahead: 'vec3 vz_airLightAt(vec3 p);\n', returns: ['vec3'], say: 'the light in the air. Write vec3 airLight(vec3 p) { return ...; }', behind: () => 'vec3 vz_airLightAt(vec3 p) { return airLight(p); }\n' },
}

const comments = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (found) => found.replace(/[^\n]/g, ' '))

const DECLARED = /^[ \t]*uniform\s+(?:(?:highp|mediump|lowp)\s+)?\w+\s+(\w+)\s*(?:\[[^\]]*\])?\s*;/gm
/** Uniforms that the library gives, for a text that declares them. */
const GIVEN = ['time', 'size', 'iTime', 'iResolution']

/** The uniforms that a text declares and the library does not give. */
export const uniformsOf = (text: string): string[] => [...comments(text).matchAll(DECLARED)].map(([, name]) => name!).filter((name) => !GIVEN.includes(name))

/** The text of an author without what the library says before it. Each line stays on its line. */
function cleaned(text: string, own: readonly string[]): string {
    const known = new Set([...own, ...GIVEN])
    return text.replace(/^[ \t]*#version[^\n]*/gm, '').replace(/^[ \t]*precision\s+\w+\s+\w+\s*;/gm, '').replace(/^[ \t]*(?:layout\s*\([^)]*\)\s*)?out\s+vec4\s+\w+\s*;/gm, '')
        .replace(DECLARED, (found, name: string) => (known.has(name) ? '' : found))
}

const BY_INSIDE = new Map(GLSL_LIBRARY.map((one) => [inside(one), one]))
// A struct of the library comes with each function that uses it.
for (const name of ['Ray', 'Hit', 'Surface']) BY_INSIDE.set(`vz_${name}`, GLSL_LIBRARY.find((one) => one.name === name)!)

const FUNCTION = /(?:^|[;}\n])\s*(?:(?:highp|mediump|lowp)\s+)?([A-Za-z_]\w*)\s+([A-Za-z_]\w*)\s*\(([^()]*)\)\s*\{/g

/** The functions that a text defines: their names and what they return. */
export function functionsOf(text: string): Map<string, string> {
    const out = new Map<string, string>()
    for (const [, type, name] of comments(text).matchAll(FUNCTION)) if (!['return', 'else'].includes(type!)) out.set(name!, type!)
    return out
}

/** The parts of the library that a text uses, and the text itself. `before` goes before the text and `after` behind it. */
export function glslFor(text: string, options: { who: string; up: 'y' | 'z'; own?: readonly string[] }): { before: string; names: string; author: string; after: string } {
    const author = cleaned(text, options.own ?? []), plain = comments(author), used = new Set(plain.match(/[A-Za-z_]\w*/g) ?? [])
    const defined = functionsOf(author), structs = new Set([...plain.matchAll(/struct\s+(\w+)/g)].map(([, name]) => name!)), own = new Set(options.own ?? [])
    const wanted = GLSL_LIBRARY.filter(({ name, hidden }) => !hidden && used.has(name) && !defined.has(name) && !structs.has(name) && !own.has(name))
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
    const parts = GLSL_LIBRARY.filter((one) => needed.has(one)), calls = [...new Set(parts.flatMap((one) => one.calls ?? []))]
    for (const call of calls) {
        const returns = defined.get(call), { returns: right, say } = CALLS[call]
        if (returns === undefined || !right.includes(returns)) throw new GpuPictureError(`${options.who}: the GLSL calls ${wanted.filter((one) => one.calls?.includes(call)).map(({ name }) => name).join(', ') || 'a function'}, which needs ${say}${returns === undefined ? '' : `, and not ${returns} ${call}`}`)
    }
    const ahead = calls.map((call) => CALLS[call].ahead).join(''), behind = calls.map((call) => CALLS[call].behind(defined.get(call)!)).join('')
    return {
        before: `${NOISE_GLSL}${SCREEN_GLSL}const vec3 vz_UP = vec3(0.0, ${options.up === 'y' ? '1.0, 0.0' : '0.0, 1.0'});\n${ahead}${parts.map(({ code }) => code).join('')}`,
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

function hintFor(message: string, token: string, line: string, names: readonly string[]): string {
    const library = GLSL_LIBRARY.filter(({ name }) => name === token)
    if (/cannot convert from '(const )?(highp |mediump |lowp )?int' to '(highp |mediump |lowp )?float'|wrong operand types.*'(const )?(highp )?int'|wrong operand types/.test(message) && /int/.test(message)) return WHOLE
    if (/no matching overloaded function/.test(message)) {
        // A whole number in the call of a function that takes a float.
        const whole = new RegExp(`\\b${token}\\s*\\([^;]*(?<![\\w.])\\d+(?![\\w.])`).test(line) ? `. ${WHOLE}` : ''
        if (library.length > 0) return `The library has: ${library.map(({ usage }) => usage).join('; ')}${whole}`
        if (whole && names.includes(token)) return whole.slice(2)
    }
    if (/undeclared identifier|no matching overloaded function/.test(message)) {
        const close = names.filter((name) => near(token, name))
        if (close.length > 0) return `Is it ${close.slice(0, 3).join(' or ')}?`
        return /no matching/.test(message) ? `No function ${token} takes these arguments. A function must come before the place that calls it` : `Give it as a uniform: uniforms: { ${token}: 1 }, or write it before this line`
    }
    if (/no such field in structure|illegal vector field/.test(message)) return 'A Ray has origin and direction. A Hit has found, t, p, n and id. A Surface has color, rough, metal and glow'
    if (/redefinition|already has a body|redeclared/i.test(message)) return 'The name is in use. Give it another one'
    return ''
}

/** The error for GLSL of an author that does not compile: each line of the log with the line of the author. */
export function authorError(who: string, log: string, author: string, names: { readonly uniforms?: readonly { name: string }[]; readonly textures?: readonly { name: string }[] } = {}): GpuPictureError {
    const lines = author.split('\n'), shown: string[] = [], told = new Set<number>()
    const own = [...(names.uniforms ?? []), ...(names.textures ?? [])].map(({ name }) => name)
    const known = [...own, ...functionsOf(author).keys(), ...GLSL_LIBRARY.filter(({ hidden }) => !hidden).map(({ name }) => name)]
    for (const found of log.split('\n')) {
        const match = /^ERROR:\s*(\d+):(\d+):\s*(?:'([^']*)'\s*:\s*)?(.*)$/.exec(found.replace(/\0/g, ''))
        if (!match || shown.length >= 4) continue
        const [, file, at, rawToken, rawMessage] = match, line = Number(at), clean = (value: string) => value.replace(/\bvz_(get_)?/g, '')
        const token = clean(rawToken ?? ''), message = clean(rawMessage ?? '').trim()
        if (file !== '1') {
            shown.push(`  ${token ? `${token}: ` : ''}${message}`)
            continue
        }
        // One error makes others on its line.
        if (told.has(line)) continue
        told.add(line)
        const around = [line - 1, line, line + 1].filter((n) => n >= 1 && n <= lines.length).map((n) => `  ${n === line ? '>' : ' '} ${String(n).padStart(4)} | ${lines[n - 1]}`)
        const hint = hintFor(message, token, lines[line - 1] ?? '', known)
        shown.push(`  line ${line}: ${token ? `${token}: ` : ''}${message}${hint ? `. ${hint}` : ''}\n${around.join('\n')}`)
    }
    return new GpuPictureError(`${who}: the GLSL does not compile.\n${shown.join('\n') || log}`)
}
