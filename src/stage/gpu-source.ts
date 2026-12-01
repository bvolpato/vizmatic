import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import type { CompiledFilm, CompileOverrides } from './stage'
import { viewOfTables, withParts } from './parts-entry'

export interface GpuFilmSource {
    file: string
    overrides: CompileOverrides
    /** The bytes of a font that the film brings, such as 'poster/400'. */
    fontFile(file: string): Promise<ArrayBuffer>
    expected: { width: number; height: number; fps: number; duration: number; title: string }
}

const sources = new WeakMap<CompiledFilm, GpuFilmSource>()

/** The CLI already knows the source module; retaining that association avoids transferring every draw list. */
export function rememberGpuSource(film: CompiledFilm, file: string): void {
    sources.set(film, {
        file: resolve(file),
        // A film of an older engine has no such method. The page then does not draw the film.
        fontFile: async (font) => film.fontFile(font),
        // Who draws the solids is known before the page gets this.
        get overrides() { return { look: film.look, fps: film.fps, ...(film.ownBloom ? { bloom: film.bloom } : {}), background: film.background, imageNetwork: 'deny' as const, ...(film.stage?.solids ? { solids: film.stage.solids.by } : {}) } },
        expected: { width: film.width, height: film.height, fps: film.fps, duration: film.duration, title: film.title },
    })
}

export function gpuSourceOf(film: CompiledFilm): GpuFilmSource | undefined { return sources.get(film) }

/** esbuild is already supplied by tsx, as it is for the local preview server. */
export function loadEsbuild(): typeof import('esbuild') {
    const from = createRequire(import.meta.url || __filename)
    try { return from('esbuild') } catch { return createRequire(from.resolve('tsx/package.json'))('esbuild') }
}

export async function bundleGpuFilm(source: GpuFilmSource): Promise<Uint8Array> {
    const result = await loadEsbuild().build({
        entryPoints: [source.file], bundle: true, format: 'esm', target: 'es2022', platform: 'browser',
        write: false, outfile: 'film.js', minify: true, logLevel: 'silent', jsx: 'automatic', define: viewOfTables(),
        plugins: [{
            name: 'vizmatic-gpu-film',
            setup(build) {
                build.onResolve({ filter: /^vizmatic\/stage$/ }, () => ({ path: './engine/stage.js', external: true }))
                withParts(build, './engine/stage.js')
                build.onResolve({ filter: /^vizmatic(?:\/stage\/export)?$/ }, ({ path }) => ({
                    errors: [{ text: `GPU films import vizmatic/stage, vizmatic/parts and vizmatic/tabletop; ${path} requires the CPU backend.` }],
                }))
            },
        }],
    })
    return result.outputFiles[0].contents
}
