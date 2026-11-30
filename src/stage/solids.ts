/** Who draws the solids of a film: the GPU of a browser, or the CPU. It is one of the two for a whole render. */
import { GpuPictureError } from './gpu-picture'
import { gpuPage } from './gpu-pictures'
import type { CompiledFilm } from './stage'

export type SolidsBy = 'auto' | 'cpu' | 'gpu'

/** A scene of solids, with what only the GPU draws of it. Without `must`, the CPU cannot draw it at all. */
export interface SolidsScene {
    readonly gpuOnly: { readonly must: readonly string[]; readonly may: readonly string[] }
}

/** The solids of a film. A stage has it. */
export interface FilmSolids {
    by: SolidsBy
    /** The scenes that the callback of the film made. */
    readonly scenes: SolidsScene[]
    /** What the other scenes that a frame had need from a GPU, such as those that a drawing makes for each frame. Null when there was none. */
    others: { must: string[]; may: string[] } | null
    /** Why it is the one or the other, when that is known. */
    reason: string | null
    /** The shot whose nodes are made now: its first scene in the list, and the number of that one. */
    shot?: { readonly first: number; readonly number: number } | null
}

export interface SolidsChoice {
    readonly by: 'cpu' | 'gpu'
    readonly reason: string
}

const listed = (names: readonly string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/**
 * Choose who draws the solids of a film, one time. Null when it has none. A process that renders a part of the film
 * compiles it with the choice of its parent, as `solids`.
 */
export async function chooseSolids(film: CompiledFilm): Promise<SolidsChoice | null> {
    // A film of an older engine has no such list.
    const solids = film.stage?.solids as FilmSolids | undefined
    if (!solids || (solids.scenes.length === 0 && !solids.others)) return null
    if (solids.reason === null) {
        const { by, reason } = await choose(solids)
        solids.by = by
        solids.reason = reason
    }
    return { by: solids.by as SolidsChoice['by'], reason: solids.reason }
}

async function choose({ by, scenes, others }: FilmSolids): Promise<SolidsChoice> {
    const all = [...scenes.map(({ gpuOnly }) => gpuOnly), ...(others ? [others] : [])], must = [...new Set(all.flatMap((one) => one.must))], may = [...new Set(all.flatMap((one) => one.may))]
    const without = may.length > 0 ? `, without ${listed(may)}, which only a GPU draws` : ''
    const stop = (why: string): never => { throw new GpuPictureError(`${must[0]}: the solids of this film have ${listed(must)}, which only the GPU of a browser draws, and ${why}`) }
    if (by === 'cpu') {
        if (must.length > 0) stop('--solids cpu asks for the CPU. Leave it out, or use meshes in the place of fields and one lamp with a shadow')
        return { by, reason: `the CPU draws the solids, as you asked${without}` }
    }
    const page = await gpuPage()
    if (page.missing !== undefined) {
        const install = 'Install Google Chrome, Microsoft Edge or Chromium, or set VIZMATIC_BROWSER_EXECUTABLE_PATH to the program'
        if (must.length > 0) stop(`there is no browser. ${install}`)
        if (by === 'gpu') throw new GpuPictureError(`solid3d: --solids gpu asks for the GPU of a browser, and there is no browser. ${install}, or leave the option out`)
        return { by: 'cpu', reason: `the CPU draws the solids${without}, because there is no browser for the GPU` }
    }
    if (!page.software) return { by: 'gpu', reason: `the GPU draws the solids (${page.device})` }
    const device = page.device || 'none'
    if (by === 'gpu' || must.length + may.length > 0) return { by: 'gpu', reason: `the browser draws the solids with no GPU (${device}), which is right and slow${by === 'gpu' ? '' : `, because they have ${listed([...must, ...may])}`}` }
    return { by: 'cpu', reason: `the CPU draws the solids, because the browser has no GPU (${device})` }
}
