import { readFile } from 'node:fs/promises'
import { componentCatalog } from '../component-catalog'
import { buildComponentPropMetadata, type ComponentPropMetadataBundle } from '../build-component-props'
import { preparePlaygroundSource } from '../../src/playground-source'
import { FEATURED } from '../../src/catalog/featured'
import { GLSL_SUMMARIES, GLSL_TAGS, LOOK_WORDS, MATERIAL_WORDS, MOOD_TAGS, PALETTE_WORDS, PARTICLE_WORDS, PROP_TAGS, SOUND_OPTIONS, SOUND_TAGS } from '../../src/catalog/families'
import { CATALOG_KINDS, CATALOG_SCHEMA, type Catalog, type CatalogEntry, type CatalogKind, type CatalogNeed, type CatalogParam, type CatalogRecord } from '../../src/catalog/types'
import { GLSL_LIBRARY } from '../../src/stage/gpu-glsl-library'
import { LOOKS, type LookName } from '../../src/stage/look'
import { FILM_TEMPLATES } from '../../src/stage/templates'
import { propSizes3d } from '../../src/stage/three/props/sizes'
import { hasPreview, PREVIEW_HEIGHT, PREVIEW_WIDTH, previewFile, readExamples, readPreviews, SINCE_FILE, type Example, type PreviewsFile } from './examples'
import { GuideLinks } from './guides'
import { StageTypes } from './params'
import { RECORD_SETS } from './records'
import { readMoods, readPalettes, readSounds } from './sounds'

/** Props that a figure takes from its parent, and that say nothing about a component. */
const COMPONENT_NOISE = new Set(['children', 'colors', 'style', 'key'])

/** Of the many objects, what a film is about comes before its simple shapes. */
const GROUP_TAGS: Readonly<Record<string, string>> = { 'Systems and computer science': 'systems', '3D': '3d', 'Math objects': 'math', 'Light and particles': 'effects', 'Bring in existing work': 'import', Shapes: 'shapes', 'Reveal and dismiss': 'reveal', Change: 'change', Emphasis: 'emphasis', Timing: 'timing', Camera: 'camera' }
const OBJECT_ORDER = ['3d', 'effects', 'systems', 'math', 'import', 'shapes']

const words = (name: string): string => name.replace(/3d$/, ' 3D').replace(/([a-z0-9])([A-Z])/g, (_all, a: string, b: string) => `${a} ${b.toLowerCase()}`).replace(/[-_]/g, ' ').replace(/\s+/g, ' ').trim()
const title = (name: string): string => { const said = words(name); return said[0]!.toUpperCase() + said.slice(1) }
const sentence = (text: string): string => { const said = text.trim(); const first = said[0]!.toUpperCase() + said.slice(1); return /[.!?]$/.test(first) ? first : `${first}.` }
const tagsOf = (...lists: readonly string[]): string[] => [...new Set(lists.flatMap((list) => list.split(',')).map((tag) => tag.trim().toLowerCase()).filter(Boolean))]

/** Ids differ by more than their large letters, because a file name does not. A struct of the library has a name like its maker. */
const glslId = (name: string): string => (/^[A-Z][a-z]/.test(name) ? `${name.toLowerCase()}-struct` : name)

/** The exports of a module that have neither a record nor a reason to have none. */
export function missingExports(values: readonly string[], records: readonly CatalogRecord[], engine: readonly string[]): string[] {
    const known = new Set<string>([...records.flatMap(({ name, covers = [] }) => [name, ...covers]), ...engine])
    return values.filter((name) => !known.has(name)).sort()
}

type Draft = Omit<CatalogEntry, 'example' | 'preview' | 'cost' | 'since'> & { example?: string | null; preview?: CatalogEntry['preview']; since?: string }

export interface CatalogBuild {
    catalog: Catalog
    examples: Map<string, Example>
    previews: PreviewsFile
    /** What is wrong, one line each, with what to do. */
    problems: string[]
    /** Entries with no version yet. */
    undated: string[]
}

export async function buildCatalog(): Promise<CatalogBuild> {
    const [packageText, examples, previews, guides, sounds, moods, palettes, sinceText] = await Promise.all([
        readFile('package.json', 'utf8'), readExamples(), readPreviews(), GuideLinks.read(), readSounds(), readMoods(), readPalettes(), readFile(SINCE_FILE, 'utf8').catch(() => '{}'),
    ])
    const { name, version, homepage } = JSON.parse(packageText) as { name: string; version: string; homepage: string }
    const since = new Map(Object.entries(JSON.parse(sinceText) as Record<string, string[]>).flatMap(([at, ids]) => ids.map((id) => [id, at] as const)))
    const problems: string[] = [], modules = RECORD_SETS.map((set) => ({ ...set, types: new StageTypes(set.module, set.entries) }))
    const types = modules[0]!.types
    const drafts: Draft[] = []
    const add = (kind: CatalogKind, id: string, rest: Partial<Draft> & Pick<Draft, 'summary' | 'call' | 'import'>) => {
        drafts.push({ id, kind, title: title(id.split(/[/.]/).pop()!), tags: [], params: [], sets: [], needs: [], related: [], notes: [], covers: [], guide: '', ...rest })
    }

    const guideOf = ({ name, guide }: CatalogRecord): string => {
        if (!guide) return guides.of(name)
        try { return guides.section(...guide, name) } catch (error) {
            problems.push((error as Error).message)
            return ''
        }
    }
    for (const { module, types, records, engine, file } of modules) {
        for (const name of missingExports(types.values(), records, engine)) {
            problems.push(`${module} exports ${name}, and the catalog has no entry for it. Add a record in ${file}, name it in the covers of one, or add it to the exports there that a film does not use.`)
        }
        for (const record of records) {
            const { params, sets } = types.of(record.name)
            // What the call names beside the record itself, such as an easing.
            const also = (record.covers ?? []).filter((name) => new RegExp(`(?<![\\w.])${name}(?!\\w)`).test(record.call))
            add(record.kind, record.name, {
                ...(record.title ? { title: record.title } : {}), since: record.since, summary: record.summary, tags: tagsOf(record.tags, GROUP_TAGS[record.group] ?? ''), call: record.call, params: record.params ? [...record.params] : params, sets: record.params ? [] : sets,
                import: `import { ${[record.name, ...also].sort((a, b) => a.localeCompare(b, 'en')).join(', ')} } from '${record.module ?? module}'`,
                needs: [...record.needs ?? []], related: [...record.related ?? []], notes: [...record.notes ?? []], covers: [...record.covers ?? []], guide: guideOf(record),
            })
        }
    }

    const props = types.members('prop3d'), sizes = propSizes3d as Readonly<Record<string, { size: readonly number[]; spots: readonly string[] }>>
    for (const [prop, tags] of Object.entries(PROP_TAGS)) {
        const about = props.get(prop)!, { size, spots } = sizes[prop]!
        if (!about.doc) problems.push(`prop3d.${prop} has no comment, and the comment is its summary in the catalog. Write one sentence over the function: what it is.`)
        const shown = spots.length > 6 ? [...spots.slice(0, 4), '...', spots[spots.length - 1]!] : spots
        const [what, ...more] = sentence((about.doc || prop).replace(/`/g, '')).split(/(?<=[.!?]) (?=[A-Z])/)
        add('thing', `prop3d.${prop}`, {
            summary: what!, tags: tagsOf(tags, '3d prop'), call: `prop3d.${prop}({ at: [0, 0, 0] })`, import: "import { prop3d } from 'vizmatic/stage'",
            params: about.params, sets: about.sets, related: ['prop3d', 'solid3d'], guide: guides.section('three-d', 'Props'),
            notes: [...more, `${size.join(' by ')} meters: width, depth and height.`, `Its spots, for a hand or a light: ${shown.join(', ')}.`],
        })
    }
    for (const [material, [summary, tags]] of Object.entries(MATERIAL_WORDS)) {
        add('material', `material/${material}`, { title: title(material), summary, tags: tagsOf(tags, 'texture, surface, background'), call: `material('${material}')`, import: "import { material } from 'vizmatic/stage'", sets: ['MaterialOptions'], related: ['material'], guide: guides.section('objects', 'Materials') })
    }
    for (const [preset, [summary, tags]] of Object.entries(PARTICLE_WORDS)) {
        add('object', `particles/${preset}`, { title: title(preset), summary, tags: tagsOf(tags, 'particles, effects'), call: `particles('${preset}')`, import: "import { particles } from 'vizmatic/stage'", sets: ['ParticleOptions'], related: ['particles'], guide: guides.section('objects', 'Particles') })
    }
    for (const [look, [note, tags]] of Object.entries(LOOK_WORDS)) {
        const { dark, background, bloom, colors } = LOOKS[look as LookName]
        add('look', `look/${look}`, {
            title: title(look), summary: note, tags: tagsOf(tags, dark ? 'dark look' : 'light look', 'colors, theme, style, palette, art direction'), call: `film({ look: '${look}' }, (s) => { ... })`, import: '', related: ['film'], guide: guides.section('looks', 'The looks'),
            notes: [`The ground is ${background}, and the bloom is ${bloom}.`, `Its colors by name: ${Object.keys(colors).join(', ')}.`],
        })
    }
    for (const template of FILM_TEMPLATES) {
        add('template', `template/${template.name}`, {
            title: `${title(template.name)} film`, summary: template.description, tags: tagsOf('starter, scaffold, new film, start, boilerplate', { explainer: 'lesson, math, graph', equation: 'math, derivation, proof', architecture: 'services, system, diagram, network, packets', chart: 'data, bars, report', deck: 'slides, presentation, talk', story: 'launch, trailer, product, marketing', narrated: 'voice over, lesson, narration' }[template.name] ?? ''),
            call: `vizmatic new intro --template ${template.name}`, import: '', related: ['film'], guide: 'docs/cli.html', example: template.source ?? null,
        })
    }
    for (const part of GLSL_LIBRARY.filter(({ hidden }) => !hidden)) {
        const [call, about = ''] = part.usage.split(/: (.*)/s) as [string, string?], own = GLSL_SUMMARIES[part.name], [first = '', ...more] = about.split(/(?<=\.) /)
        add('glsl', `glsl/${glslId(part.name)}`, {
            title: part.name, summary: own ?? (first ? sentence(first) : `${sentence(part.group)} ${call}`), tags: tagsOf(GLSL_TAGS[part.name] ?? '', part.group.replace(/ and /g, ', '), 'shader'), call, import: '', related: ['shader'], needs: ['gpu'],
            guide: guides.section('shaders', 'The library of GLSL'), notes: [...(own && first ? [sentence(first)] : []), ...more.map(sentence), ...(part.calls?.length ? [`It calls ${part.calls.map((name) => `${name}()`).join(' and ')} of yours.`] : [])],
        })
    }
    const soundParams: CatalogParam[] = SOUND_OPTIONS.map((option) => ({ ...option }))
    for (const sound of sounds) {
        const [first, ...more] = sound.description.split(/(?<=\.) /)
        add('sound', `sound/${sound.name}`, {
            title: title(sound.name), summary: first!, tags: tagsOf(SOUND_TAGS[sound.name] ?? '', sound.group.replace(/,/g, ''), 'sound effect'), call: `{ "sound": "${sound.name}", "word": "now" }`, import: '', needs: ['uv'], sets: ['SoundOptions'],
            params: sound.materials.length ? [{ name: 'material', type: sound.materials.map((material) => `'${material}'`).join(' | '), default: sound.materials[0], about: 'What it is made of.' }] : [],
            notes: [...more, `${sound.seconds} seconds. Listen to it: vizmatic sounds render ${sound.name} --out ${sound.name}.wav`], guide: guides.section('narrated-films', 'Sound'),
        })
    }
    for (const mood of moods) {
        add('music', `music/${mood.name}`, { title: title(mood.name), summary: `A mood of the score. ${mood.sounds}`, tags: tagsOf(MOOD_TAGS[mood.name] ?? '', 'mood, score, soundtrack, composed music'), call: `{ "tempo": 100, "key": "D major", "mood": "${mood.name}" }`, import: '', needs: ['uv'], notes: [`Its own energy is ${mood.energy}, from 0 to 1.`, 'The line is a whole score.json. Run vizmatic narrated score <folder>, and listen to it.'], guide: guides.section('narrated-films', 'The music') })
    }
    for (const palette of palettes) {
        const [summary, tags] = PALETTE_WORDS[palette] ?? []
        if (!summary) problems.push(`The palette ${palette} of vizmatic sounds bed has no line in PALETTE_WORDS of src/catalog/families.ts. Add one.`)
        else add('music', `music/bed-${palette}`, { title: `${title(palette)} bed`, summary, tags: tagsOf(tags!), call: `vizmatic sounds bed --voice voice.wav --palette ${palette} --out bed.wav`, import: '', needs: ['uv'], guide: guides.section('narrated-films', 'Your own recording, and the pad') })
    }
    const metadata = buildComponentPropMetadata(componentCatalog.flatMap(({ components }) => components.map((component) => component.name)))
    for (const category of componentCatalog) for (const component of category.components) {
        const { width, height } = preparePlaygroundSource(component.example).metadata, scale = Math.min(0.5, 480 / width, 480 / height)
        add('component', `component/${component.name}`, {
            title: component.name, summary: component.description, tags: tagsOf((component.searchTerms ?? []).join(','), category.label, 'figure, tsx'), call: `<${component.name} ... />`, import: `import { ${component.name} } from 'vizmatic'`,
            params: componentParams(metadata, component.name), example: component.example, guide: `components.html#component-${component.name}`,
            // The build of the site draws these in both themes, from the same examples.
            preview: { file: `assets/components/${component.name}_dark.png`, width: Math.round(width * scale), height: Math.round(height * scale), time: 0 },
        })
    }

    const ids = new Set(drafts.map(({ id }) => id)), undated: string[] = []
    const entries = drafts.map((draft): CatalogEntry => {
        const example = examples.get(draft.id), record = previews.previews[draft.id]
        const dated = draft.since ?? since.get(draft.id)
        if (!dated) undated.push(draft.id)
        for (const other of draft.related) if (!ids.has(other)) problems.push(`The entry ${draft.id} is related to ${other}, and there is no such entry. Change "related" in its record.`)
        return {
            id: draft.id, kind: draft.kind, title: draft.title, summary: draft.summary, tags: draft.tags, import: draft.import, call: draft.call, params: draft.params, sets: draft.sets,
            example: example?.source ?? draft.example ?? null,
            preview: record && hasPreview(draft.id) ? { file: previewFile(draft.id), width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT, time: record.time } : draft.preview ?? null,
            cost: record?.cost ?? null,
            needs: needsOf(draft.needs, example), since: dated ?? version, related: draft.related, notes: draft.notes, covers: draft.covers, guide: draft.guide,
        }
    })
    const small = drafts.map(({ id }) => id.toLowerCase()), twice = drafts.filter((_draft, index) => small.indexOf(small[index]!) !== index)
    for (const { id } of twice) problems.push(`Two entries of the catalog have the id ${id}, where large and small letters are one. Give one of them another name.`)
    for (const id of examples.keys()) if (!ids.has(id)) problems.push(`${examples.get(id)!.path} is an example of ${id}, and there is no such entry. Name the file by the id of its entry.`)
    if (undated.length > 0) problems.push(`These entries have no version in ${SINCE_FILE}: ${undated.slice(0, 6).join(', ')}${undated.length > 6 ? ` and ${undated.length - 6} more` : ''}. Run pnpm catalog:update.`)

    const order = Object.keys(CATALOG_KINDS) as CatalogKind[]
    for (const id of FEATURED) if (!ids.has(id)) problems.push(`FEATURED of src/catalog/featured.ts names ${id}, and there is no such entry. Take it out of the list.`)
    // What shows the most comes first. The search has its own order.
    const rank = ({ id, kind, tags }: CatalogEntry) => (FEATURED.includes(id) ? FEATURED.indexOf(id) - FEATURED.length : kind === 'object' ? OBJECT_ORDER.findIndex((name) => tags.includes(name)) : 0)
    entries.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || rank(a) - rank(b))
    const catalog: Catalog = {
        schemaVersion: CATALOG_SCHEMA, name, version, count: entries.length, site: homepage.endsWith('/') ? homepage : `${homepage}/`,
        kinds: order.map((kind) => {
            const some = entries.filter((entry) => entry.kind === kind)
            return { kind, ...CATALOG_KINDS[kind], entries: some.length, examples: some.filter(({ example }) => example !== null).length, previews: some.filter(({ preview }) => preview !== null).length }
        }),
        paramSets: { ...types.sets, SoundOptions: soundParams },
        entries,
    }
    return { catalog, examples, previews, problems, undated }
}

/** A shader draws on a GPU only, so an example with one needs it too. */
function needsOf(needs: readonly CatalogNeed[], example: Example | undefined): CatalogNeed[] {
    const gpu = example && /\b(?:shader|field3d)\(/.test(example.source) ? ['gpu' as const] : []
    return [...new Set([...needs, ...gpu])]
}

function componentParams({ enums, propsByComponent }: ComponentPropMetadataBundle, name: string): CatalogParam[] {
    return propsByComponent[name]!.filter((prop) => !COMPONENT_NOISE.has(prop.name)).map((prop) => {
        const values = prop.allowedValuesRef ? enums[prop.allowedValuesRef] : undefined
        const type = values && values.length <= 14 ? values.map((value) => (typeof value === 'string' ? `'${value}'` : String(value))).join(' | ') : prop.type.length > 120 ? `${prop.type.slice(0, 117)}...` : prop.type
        return { name: prop.name, type, ...(prop.required ? { required: true as const } : {}), ...(prop.description ? { about: prop.description.length > 160 ? `${prop.description.slice(0, 157)}...` : prop.description } : {}) }
    })
}

/** The bytes of `catalog.json`: one entry on each line, so that a change of one entry is a change of one line. */
export function catalogJson(catalog: Catalog): string {
    const { entries, ...head } = catalog, top = JSON.stringify(head, null, 2)
    return `${top.slice(0, -2)},\n  "entries": [\n${entries.map((entry) => `    ${JSON.stringify(entry)}`).join(',\n')}\n  ]\n}\n`
}
