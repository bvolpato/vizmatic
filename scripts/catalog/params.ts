import { resolve } from 'node:path'
import ts from 'typescript'
import type { CatalogParam } from '../../src/catalog/types'

/** Interfaces that many entries take. The index has them one time. */
const SHARED = new Set(['ShapeStyle', 'AnimOptions', 'PropOptions', 'MaterialOptions', 'ParticleOptions'])
const LONGEST_TYPE = 150, LONGEST_ABOUT = 190

export interface FilmParams {
    /** The comment of the export. */
    doc: string
    params: CatalogParam[]
    sets: string[]
}

const one = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** What a comment says of a default, and of a range. The rest of the comment is what the option is. */
export function readComment(doc: string): Pick<CatalogParam, 'default' | 'range' | 'about'> {
    let text = one(doc).replace(/`([^`]*)`/g, '$1')
    let found: string | undefined
    const take = (pattern: RegExp, value: (match: RegExpExecArray) => string) => {
        const match = pattern.exec(text)
        if (!match || found !== undefined) return
        found = value(match)
        text = one(text.replace(match[0], ' '))
    }
    take(/(?:^|(?<=[.!?] ))(?:It defaults to|Defaults to|The default is) ((?:[^.]|\.(?=\S))+)(?:\.|$)/, (m) => m[1]!)
    take(/(?:^|(?<=[.!?] ))(On|Off) by default\.?/, (m) => (m[1] === 'On' ? 'true' : 'false'))
    take(/, and (\S+) by default/, (m) => m[1]!)
    take(/, (\S+) by default/, (m) => m[1]!)
    const range = /\bfrom (-?\d+(?:\.\d+)?)(?:, [^,]*,)? to (-?\d+(?:\.\d+)?)/.exec(text)
    let about = text
    if (about.length > LONGEST_ABOUT) {
        // Whole sentences, as many as there is room for, and the first one in any case.
        const sentences = about.match(/(?:[^.!?]|[.!?](?=\S))+[.!?]?\s*/g) ?? [about]
        about = sentences[0]!
        for (const sentence of sentences.slice(1)) { if (about.length + sentence.length > LONGEST_ABOUT) break; about += sentence }
        about = about.trim()
    }
    return { ...(found === undefined ? {} : { default: found.trim() }), ...(range ? { range: `${range[1]} to ${range[2]}` } : {}), ...(about ? { about } : {}) }
}

export class StageTypes {
    private readonly checker: ts.TypeChecker
    private readonly exported = new Map<string, ts.Symbol>()
    private readonly named = new Map<string, CatalogParam[]>()
    /** Options that not all forms of a call need. */
    private readonly loose = new Set<ts.Symbol>()

    /** The types of one module, such as `src/stage/index.ts`. The first file that exports a name has it. */
    constructor(private readonly module: string, entries: readonly string[]) {
        const config = ts.readConfigFile('tsconfig.json', ts.sys.readFile)
        const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd(), {}, 'tsconfig.json')
        const roots = entries.map((entry) => resolve(entry))
        const program = ts.createProgram({ rootNames: roots, options: parsed.options })
        this.checker = program.getTypeChecker()
        for (const root of roots) {
            const file = program.getSourceFile(root)
            const module = file && this.checker.getSymbolAtLocation(file)
            if (!module) throw new Error(`The catalog cannot read the types of ${root}.`)
            for (const symbol of this.checker.getExportsOfModule(module)) if (!this.exported.has(symbol.name)) this.exported.set(symbol.name, symbol)
        }
    }

    /** The shared sets that an entry took. */
    get sets(): Record<string, CatalogParam[]> { return Object.fromEntries([...this.named].sort(([a], [b]) => a.localeCompare(b))) }

    /** The names of the values that a film can import, without the classes. */
    values(): string[] {
        return [...this.exported].filter(([, symbol]) => {
            const target = this.target(symbol)
            return (target.flags & ts.SymbolFlags.Value) !== 0 && (target.flags & ts.SymbolFlags.Class) === 0
        }).map(([name]) => name)
    }

    of(name: string): FilmParams { return this.read(this.symbol(name)) }

    /** The members of an object of functions, such as `prop3d`. */
    members(name: string): Map<string, FilmParams> {
        const symbol = this.symbol(name), type = this.checker.getTypeOfSymbolAtLocation(symbol, symbol.valueDeclaration!)
        return new Map(this.checker.getPropertiesOfType(type).map((member) => [member.name, this.read(this.behind(member))]))
    }

    private symbol(name: string): ts.Symbol {
        const symbol = this.exported.get(name)
        if (!symbol) throw new Error(`The catalog has a record for ${name}, and ${this.module} does not export it. Remove the record, or export it.`)
        return this.target(symbol)
    }

    private target(symbol: ts.Symbol): ts.Symbol { return symbol.flags & ts.SymbolFlags.Alias ? this.checker.getAliasedSymbol(symbol) : symbol }

    /** The function behind a shorthand member, such as `die` in `{ die, coin }`. */
    private behind(member: ts.Symbol): ts.Symbol {
        const declaration = member.valueDeclaration
        const value = declaration && ts.isShorthandPropertyAssignment(declaration) ? this.checker.getShorthandAssignmentValueSymbol(declaration) : undefined
        return value ? this.target(value) : member
    }

    private doc(symbol: ts.Symbol): string { return one(ts.displayPartsToString(symbol.getDocumentationComment(this.checker))) }

    private read(symbol: ts.Symbol): FilmParams {
        const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0]
        if (!declaration) return { doc: this.doc(symbol), params: [], sets: [] }
        const signatures = this.checker.getTypeOfSymbolAtLocation(symbol, declaration).getCallSignatures()
        const signature = signatures.reduce<ts.Signature | undefined>((most, next) => (!most || next.getParameters().length >= most.getParameters().length ? next : most), undefined)
        const params: CatalogParam[] = [], sets: string[] = []
        for (const parameter of signature?.getParameters() ?? []) {
            const at = parameter.valueDeclaration
            if (!at || !ts.isParameter(at)) continue
            const type = this.checker.getNonNullableType(this.checker.getTypeOfSymbolAtLocation(parameter, at))
            const required = !at.questionToken && !at.initializer && !at.dotDotDotToken
            const options = this.optionsOf(parameter.name, type)
            if (!options) {
                const name = ts.isIdentifier(at.name) ? `${at.dotDotDotToken ? '...' : ''}${at.name.text}` : 'options'
                params.push({ name, type: this.text(at.type, type), argument: true, ...(required ? { required: true as const } : {}) })
                continue
            }
            const shared = new Map<string, ts.Symbol[]>()
            for (const option of options) {
                const owner = this.ownerOf(option)
                if (SHARED.has(owner)) shared.set(owner, [...shared.get(owner) ?? [], option])
                else params.push(this.option(option))
            }
            for (const [owner, some] of shared) {
                const whole = this.shared(owner, some[0]!)
                if (whole.length === some.length) sets.push(owner)
                else params.push(...some.map((option) => this.option(option)))
            }
        }
        return { doc: this.doc(symbol), params, sets: [...new Set(sets)] }
    }

    private shared(owner: string, member: ts.Symbol): CatalogParam[] {
        const known = this.named.get(owner)
        if (known) return known
        const parent = member.declarations![0]!.parent as ts.InterfaceDeclaration
        const all = this.checker.getPropertiesOfType(this.checker.getTypeAtLocation(parent.name)).filter((option) => this.ownerOf(option) === owner).map((option) => this.option(option))
        this.named.set(owner, all)
        return all
    }

    private ownerOf(option: ts.Symbol): string {
        const parent = option.declarations?.[0]?.parent
        return parent && ts.isInterfaceDeclaration(parent) ? parent.name.text : ''
    }

    /** The options of an object of options. A point, a node and a list are not one. */
    private optionsOf(name: string, type: ts.Type): ts.Symbol[] | null {
        // Options in one of some forms, such as a camera or its eye and target: the options of all the forms.
        if (type.isUnion()) {
            const forms = type.types.map((form) => this.optionsOf(name, form))
            if (forms.some((form) => form === null)) return null
            const all = new Map<string, ts.Symbol>()
            for (const option of forms.flatMap((form) => form!)) {
                const known = all.get(option.name), never = (one: ts.Symbol) => /^(?:undefined|never)$/.test((one.declarations?.[0] as ts.PropertySignature | undefined)?.type?.getText() ?? '')
                if (!known || never(known)) all.set(option.name, option)
            }
            const needed = (form: ts.Symbol[] | null, option: string) => form!.some((one) => one.name === option && !(one.flags & ts.SymbolFlags.Optional))
            for (const option of all.values()) if (!forms.every((form) => needed(form, option.name))) this.loose.add(option)
            return [...all.values()]
        }
        if (!(type.flags & (ts.TypeFlags.Object | ts.TypeFlags.Intersection)) || this.checker.isArrayType(type) || this.checker.isTupleType(type) || type.getCallSignatures().length > 0) return null
        const members = this.checker.getPropertiesOfType(type)
        if (members.length === 0 || !members.every((member) => member.declarations?.some((at) => ts.isPropertySignature(at) && at.getSourceFile().fileName.includes('/src/')))) return null
        return /opt|style|spec|data|^__/i.test(name) || /Options|Style/.test(type.symbol?.name ?? '') ? members.filter(({ name: option }) => !option.startsWith('_')) : null
    }

    private option(option: ts.Symbol): CatalogParam {
        const at = option.declarations![0] as ts.PropertySignature
        return { name: option.name, type: this.text(at.type, this.checker.getTypeOfSymbolAtLocation(option, at)), ...(option.flags & ts.SymbolFlags.Optional || this.loose.has(option) ? {} : { required: true as const }), ...readComment(this.doc(option)) }
    }

    /** The type as it is written, with the words of a list of words in the place of its name. */
    private text(node: ts.TypeNode | undefined, type: ts.Type): string {
        const words = this.words(type)
        if (words) return words
        const written = one(node?.getText() ?? this.checker.typeToString(type, undefined, ts.TypeFormatFlags.NoTruncation))
        return written.length > LONGEST_TYPE ? `${written.slice(0, LONGEST_TYPE - 3)}...` : written
    }

    private words(type: ts.Type): string | null {
        const bare = this.checker.getNonNullableType(type)
        if (!bare.isUnion() || !bare.types.every((one) => one.isStringLiteral())) return null
        const alias = bare.aliasSymbol?.declarations?.[0]?.getText() ?? ''
        // An alias keeps the order that it was written in. The program does not.
        const order = (word: string) => { const at = alias.indexOf(`'${word}'`); return at < 0 ? Number.MAX_SAFE_INTEGER : at }
        const list = bare.types.map((one) => (one as ts.StringLiteralType).value).sort((a, b) => order(a) - order(b) || (a < b ? -1 : 1))
        return list.map((word) => `'${word}'`).join(' | ')
    }
}
