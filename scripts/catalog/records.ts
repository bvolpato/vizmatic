import type { CatalogRecord } from '../../src/catalog/types'
import { PART_RECORDS } from '../../src/parts/records'
import { TABLETOP_RECORDS } from '../../src/tabletop/records'
import { ENGINE_EXPORTS, FILM_RECORDS } from '../../src/stage/catalog'

/** The records of one module that a film imports. All ids are in one catalog, so two modules cannot have one name. */
export interface RecordSet {
    /** What a film writes after "from". */
    module: string
    /** The files that export it. */
    entries: readonly string[]
    records: readonly CatalogRecord[]
    /** Exports that a film does not use. */
    engine: readonly string[]
    /** Where an author adds a record, for a message. */
    file: string
}

/** A new module of the package, such as one of parts, is one more line here. */
export const RECORD_SETS: readonly RecordSet[] = [
    { module: 'vizmatic/stage', entries: ['src/stage/index.ts', 'src/stage/objects/from-component.ts'], records: FILM_RECORDS, engine: ENGINE_EXPORTS, file: 'src/stage/catalog.ts' },
    { module: 'vizmatic/parts', entries: ['src/parts.ts'], records: PART_RECORDS, engine: [], file: 'src/parts/records.ts' },
    { module: 'vizmatic/tabletop', entries: ['src/tabletop.ts'], records: TABLETOP_RECORDS, engine: [], file: 'src/tabletop/records.ts' },
]
