import { execFile } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { cpus, loadavg } from 'node:os'
import { promisify } from 'node:util'
import { checkFilm, film, isFilm, shader, type CompiledFilm, type FilmDefinition } from '../../src/stage/index'
import { renderFilmFrame } from '../../src/stage/export'
import { drawExamplePlates } from '../../src/stage/plates'
import { gpuPage, GpuPictures } from '../../src/stage/gpu-pictures'
import { RasterPool } from '../../src/stage/raster'
import type { CatalogCost } from '../../src/catalog/types'
import { PREVIEW_WIDTH, type Example, type PreviewRecord } from './examples'

const run = promisify(execFile)
/** Frames before they are encoded. Each run writes over the last one, and git ignores the folder. */
const SCRATCH = '.cache/catalog'
/** The frame that a cost is of. */
const COST_WIDTH = 1920
/** How many times a frame is drawn for its cost. The shortest time counts, because other programs only add to it. */
const COST_RUNS = 4
/** A frame that takes less than this many empty ones says nothing about what is in it. */
const NEARLY_EMPTY = 1.5

/** A machine that has much other work measures too much, and it says so. */
const isBusy = (): boolean => loadavg()[0]! > cpus().length / 4

/** The name of the machine, without the names of the driver. */
async function machine(by: 'cpu' | 'gpu'): Promise<string> {
    if (by === 'cpu') return `${cpus()[0]!.model}, one thread`
    const page = await gpuPage(), device = page.missing === undefined ? page.device : ''
    return /Apple M\d+(?: (?:Pro|Max|Ultra))?|NVIDIA [^,()/]+|AMD [^,()/]+|Intel[^,()/]*/.exec(device)?.[0].trim() ?? device
}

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
    private readonly empty: Partial<Record<'cpu' | 'gpu', Promise<CompiledFilm>>> = {}

    async still(example: Example, target: string, width = PREVIEW_WIDTH): Promise<Pick<PreviewRecord, 'source' | 'time'>> {
        await drawExamplePlates(resolve(example.path), await import(pathToFileURL(resolve(example.path)).href))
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

    /** One frame of 1920 by 1080, in seconds, by what draws it in a render: the GPU draws solids where there is one. Null is nearly an empty frame. */
    async cost(example: Example): Promise<CatalogCost | null> {
        let made = await compileExample(example)
        if (made.solid || made.gpu) {
            this.page ??= new GpuPictures()
            const page = await gpuPage()
            if (made.solid && page.missing === undefined && !page.software) made = await compileExample(example, 'gpu')
        }
        // A film with shots can need a GPU. A frame says if it did.
        await this.seconds(made.film, made.time)
        const by = (made.solid ? made.gpu : made.film.frame(made.time).gpu) ? 'gpu' : 'cpu', empty = await this.emptyFilm(by)
        // An empty frame beside each one, so that a moment in which the machine has other work counts for both.
        let seconds = Infinity, least = Infinity
        for (let run = 1; run <= COST_RUNS; run++) {
            least = Math.min(least, await this.seconds(empty, 0.5 + run / 600))
            seconds = Math.min(seconds, await this.seconds(made.film, Math.min(made.film.duration, made.time + run / 600)))
        }
        return seconds < NEARLY_EMPTY * least ? null : { seconds: Math.round(seconds * 100) / 100, by, on: `${await machine(by)}${isBusy() ? ', with other load' : ''}` }
    }

    private async seconds(film: CompiledFilm, time: number): Promise<number> {
        const started = performance.now()
        await renderFilmFrame(film, time, join(SCRATCH, 'cost.png'), { width: COST_WIDTH, pool: this.pool })
        return (performance.now() - started) / 1000
    }

    /** A film with nothing in it, or with a shader of one color. Each frame differs, so that each one is drawn. */
    private emptyFilm(by: 'cpu' | 'gpu'): Promise<CompiledFilm> {
        return (this.empty[by] ??= film((s) => {
            if (by === 'gpu') s.add(shader({ glsl: 'vec4 paint(vec2 at) { return vec4(0.1, 0.1, 0.1 + 0.01 * sin(time), 1.0); }' }))
            s.wait(1)
        }).compile())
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
