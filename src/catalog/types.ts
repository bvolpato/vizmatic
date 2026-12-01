/** The catalog: one entry for each thing that a film or a figure can use. `docs/catalog.json` has this shape. */

/** Goes up when a field of an entry is renamed, removed, or changes its meaning. A new field does not change it. */
export const CATALOG_SCHEMA = 1

/** The kinds, in the order in which they are shown. */
export const CATALOG_KINDS = {
    object: { title: 'Objects', about: 'Marks to put on the stage: shapes, math, systems, light, particles, and the parts of a 3D scene.' },
    chart: { title: 'Charts', about: 'Data as bars, lines, points, shares, cells and colors.' },
    text: { title: 'Text', about: 'Words, equations, numbers, quotes and handwriting.' },
    layout: { title: 'Layout', about: 'Places that are measured, and not typed.' },
    motion: { title: 'Motion', about: 'How things move: what s.play plays, the camera, cuts, springs, and their order.' },
    material: { title: 'Materials', about: 'Surfaces that look real, with light and relief.' },
    skin: { title: 'Skins', about: 'What the things of a picture from GLSL are made of.' },
    air: { title: 'Air', about: 'What flies through a picture: sparks, snow, streams of light and swarms.' },
    world: { title: 'Worlds', about: 'A place with its light and its air.' },
    thing: { title: 'Things', about: 'Props for a 3D scene, in meters.' },
    person: { title: 'People', about: 'Persons for a 3D scene, and how they move.' },
    glsl: { title: 'GLSL', about: 'Functions that the GLSL of a shader can call by name.' },
    sound: { title: 'Sounds', about: 'Sound effects for a narrated film.' },
    music: { title: 'Music', about: 'Moods of a composed score, and palettes of a quiet bed.' },
    look: { title: 'Looks', about: 'Art directions: the colors, the ground and the bloom of a film.' },
    template: { title: 'Templates', about: 'Files to start a film from.' },
    component: { title: 'Components', about: 'TSX components for figures, dashboards and documentation.' },
    helper: { title: 'Helpers', about: 'Values for a film: easings, colors, paths, random numbers.' },
} as const

export type CatalogKind = keyof typeof CATALOG_KINDS

/** What an entry needs beside the package: a GPU, uv, a font file, Node, or a person who looks or listens. */
export type CatalogNeed = 'gpu' | 'uv' | 'font' | 'node'

/** The kinds whose entries must each have an example that runs, and a preview of it. */
export const DRAWN_KINDS: readonly CatalogKind[] = ['object', 'chart', 'text', 'layout', 'material', 'skin', 'air', 'world', 'thing', 'person']

/** What a person writes about an export. The parameters, the guide and the example come from the code and the examples. */
export interface CatalogRecord<Name extends string = string> {
    readonly name: Name
    readonly kind: CatalogKind
    /** Where `vizmatic objects` lists it. */
    readonly group: string
    /** The version that it came with. */
    readonly since: string
    /** Where a film imports it from. Defaults to the module of its list of records. */
    readonly module?: string
    /** Defaults to the name in words. */
    readonly title?: string
    /** The shortest use that shows its shape. */
    readonly call: string
    /** One sentence: what it is, and when to take it. */
    readonly summary: string
    /** Other words that a person would search for, with commas. */
    readonly tags: string
    /** More of what it does, and traps. One fact for each. */
    readonly notes?: readonly string[]
    /** Ids of entries that a reader of this one may want. */
    readonly related?: readonly string[]
    /** Other exports that this record is about. */
    readonly covers?: readonly Name[]
    readonly needs?: readonly CatalogNeed[]
    /** A guide and the heading of one of its sections, where no heading has the name. */
    readonly guide?: readonly [page: string, heading: string]
    /** The parameters, where the types do not say them. */
    readonly params?: readonly CatalogParam[]
}

export interface CatalogParam {
    name: string
    /** TypeScript text, or GLSL text. */
    type: string
    /** An argument by its place. The others are options by their names. */
    argument?: true
    required?: true
    default?: string
    /** The least and the largest value, such as `0 to 1`. */
    range?: string
    about?: string
}

export interface CatalogPreview {
    /** Where the still is, from the root of the site. */
    file: string
    width: number
    height: number
    /** The time of the still in the film of the example, in seconds. */
    time: number
}

export interface CatalogCost {
    /** Seconds for one frame of 1920 by 1080. */
    seconds: number
    by: 'cpu' | 'gpu'
    /** The machine that was measured, and that it had other work, when it had. */
    on: string
}

export interface CatalogEntry {
    /** A name that is the same from one version to the next: an export of `vizmatic/stage`, or a kind and a name, such as `sound/rain`. */
    id: string
    kind: CatalogKind
    title: string
    /** One sentence: what it is, and when to take it. */
    summary: string
    tags: string[]
    /** The line that imports it. Empty for what is named in a JSON file or on a command line. */
    import: string
    /** The shortest use that shows its shape. */
    call: string
    params: CatalogParam[]
    /** Sets of `paramSets` that it takes too. */
    sets: string[]
    /** A whole film file, or a whole TSX frame, that runs as it is. Null when there is none yet. */
    example: string | null
    preview: CatalogPreview | null
    cost: CatalogCost | null
    needs: CatalogNeed[]
    /** The version that it came with. */
    since: string
    related: string[]
    /** More of what it does, and traps. */
    notes: string[]
    /** Other exports that this entry is about, such as the names of its states. */
    covers: string[]
    /** A page of the guides, from the root of the site. */
    guide: string
}

export interface CatalogKindSummary {
    kind: CatalogKind
    title: string
    about: string
    entries: number
    examples: number
    previews: number
}

export interface Catalog {
    schemaVersion: number
    name: string
    version: string
    count: number
    site: string
    kinds: CatalogKindSummary[]
    /** Options that many entries share, by the name of the set. */
    paramSets: Record<string, CatalogParam[]>
    entries: CatalogEntry[]
}
