import { execFile } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { checkFilm, isFilm, type CompiledFilm, type FilmDefinition } from '../../src/stage/index'
import { renderFilmFrame } from '../../src/stage/export'
import { gpuPage, GpuPictures } from '../../src/stage/gpu-pictures'
import { RasterPool } from '../../src/stage/raster'
import { PREVIEW_WIDTH, type Example, type PreviewRecord } from './examples'

const run = promisify(execFile)
/** Frames before they are encoded. Each run writes over the last one, and git ignores the folder. */
const SCRATCH = '.cache/catalog'
/** The frame that a cost is of. */
const COST_WIDTH = 1920
/** How many times a frame is drawn for its cost. The shortest time counts, because other programs only add to it. */
const COST_RUNS = 4

export async function loadExample(example: Example): Promise<FilmDefinition> {
    const module = await import(pathToFileURL(resolve(example.path)).href) as { default?: unknown }
    if (!isFilm(module.default)) throw new Error(`${example.path} must export a film as its default export: export default film((s) => { ... }).`)
    return module.default
}

/** The film of an example. The CPU draws its solids, where it can: each machine then has the same picture. */
export async function compileExample(example: Example, solids: 'cpu' | 'gpu' = 'cpu'): Promise<{ film: CompiledFilm; gpu: boolean; solid: boolean; time: number }> {
    const definition = await loadExample(example)
    let film = await definition.compile({ solids })
    const { scenes } = film.stage.solids, only = scenes.some(({ gpuOnly }) => gpuOnly.must.length + gpuOnly.may.length > 0)
    if (only && solids === 'cpu') film = await definition.compile({ solids: 'gpu' })
    if (!(film.duration > 0)) throw new Error(`${example.path} has no length. End it with s.wait(1).`)
    if (example.still !== null && example.still > film.duration) throw new Error(`${example.path} has its still at ${example.still} s, and the film is ${film.duration.toFixed(2)} s long. Change the first line.`)
    return { film, gpu: film.drawsOnGpu || only || (scenes.length > 0 && solids === 'gpu'), solid: scenes.length > 0, time: example.still ?? Math.round(Math.max(0, film.duration - 0.4) * 100) / 100 }
}

/** Draws examples in one process, with one page for what a GPU draws. */
export class Drawer {
    private readonly pool = new RasterPool(1)
    /** The page for GLSL and for solids stays open from one picture to the next one. */
    private page: GpuPictures | null = null

    async still(example: Example, target: string, width = PREVIEW_WIDTH): Promise<Pick<PreviewRecord, 'source' | 'time'>> {
        const { film, gpu, solid, time } = await compileExample(example), png = join(SCRATCH, 'still.png')
        if (gpu) this.page ??= new GpuPictures()
        // An author copies the example, so it passes the check of a film. A picture has nothing for the check to read.
        else if (!solid) {
            const errors = (await checkFilm(film)).diagnostics.filter(({ severity }) => severity === 'error')
            if (errors.length > 0) throw new Error(`vizmatic check finds ${errors.length} error${errors.length === 1 ? '' : 's'} in it, the first at ${errors[0]!.time.toFixed(2)} s: ${errors[0]!.message}`)
        }
        await renderFilmFrame(film, time, png, { width, pool: this.pool })
        await mkdir(dirname(target), { recursive: true })
        if (target.endsWith('.png')) await copyFile(png, target)
        else await encodeWebp(png, target)
        return { source: example.hash, time }
    }

    /** Seconds for one frame, by what draws it in a render: the GPU draws solids where there is one. */
    async cost(example: Example): Promise<Pick<PreviewRecord, 'cost' | 'by'>> {
        let made = await compileExample(example)
        if (made.solid || made.gpu) {
            this.page ??= new GpuPictures()
            const page = await gpuPage()
            if (made.solid && page.missing === undefined && !page.software) made = await compileExample(example, 'gpu')
        }
        const { film, solid, gpu, time } = made
        let seconds = Infinity
        for (let run = 0; run < COST_RUNS; run++) {
            const started = performance.now()
            // Another time in each run, so that no picture of the last one is used again.
            await renderFilmFrame(film, Math.min(film.duration, time + (run + 1) / 600), join(SCRATCH, 'cost.png'), { width: COST_WIDTH, pool: this.pool })
            seconds = Math.min(seconds, (performance.now() - started) / 1000)
        }
        // A film with shots can need a GPU. This frame says if it did.
        return { cost: Math.round(seconds * 1000) / 1000, by: (solid ? gpu : film.frame(time).gpu) ? 'gpu' : 'cpu' }
    }

    async close(): Promise<void> {
        await this.pool.close()
        await this.page?.close()
    }
}

/** A small picture for the site. A preview has about 10 to 40 KB. */
async function encodeWebp(png: string, webp: string): Promise<void> {
    try {
        await run('ffmpeg', ['-v', 'error', '-nostdin', '-y', '-i', png, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '82', '-compression_level', '6', '-pix_fmt', 'yuv420p', webp])
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && !/Unknown encoder|libwebp/.test(String(error))) throw error
        await run('cwebp', ['-quiet', '-q', '82', '-m', '6', png, '-o', webp])
    }
}
