import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseFilmArgs } from '../src/film-cli'
import { compileFilm, dynamic, field3d, film, mesh3d, part3d, solid3d, type Part3D, type Solid3DOptions } from '../src/stage'
import { chooseSolids, type SolidsBy } from '../src/stage/solids'

const { ball } = mesh3d
const filmOf = (solids: SolidsBy, options: Partial<Solid3DOptions> = {}, parts: () => Part3D[] = () => [part3d(ball(1), { color: '#808080' })]) =>
    compileFilm(film({ width: 64, height: 36, fps: 10, bloom: 0 }, (s) => { s.add(solid3d({ eye: [0, -5, 1], target: [0, 0, 0], width: 64, height: 36, detail: 1, ...options }).add(...parts())); s.wait(1) }), { solids })
const field = () => [field3d({ distance: 'sdSphere(p, 1.0)', material: { color: '#808080' }, bound: 1 })]
const lamps: Partial<Solid3DOptions> = { lights: [0, 1].map((x) => ({ at: [x, 0, 3] as const, reach: 5, shadow: true })) }

describe('who draws the solids', () => {
    let directory = ''
    beforeEach(async () => { directory = await mkdtemp(join(tmpdir(), 'vizmatic-solids-')) })
    afterEach(async () => { vi.unstubAllEnvs(); vi.resetModules(); await rm(directory, { recursive: true, force: true }) })
    const browser = async (script: string) => { const file = join(directory, 'browser'); await writeFile(file, script); await chmod(file, 0o755); vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', file) }

    it('is the CPU where there is no browser, and says what is left out', async () => {
        vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', join(directory, 'none'))
        const plain = await filmOf('auto')
        expect(plain.frame(0.5).gpu).toBe(true)
        expect(await chooseSolids(plain)).toEqual({ by: 'cpu', reason: 'the CPU draws the solids, because there is no browser for the GPU' })
        // All frames are of the CPU then, also the one that was made before.
        expect(plain.frame(0.5).gpu).toBeUndefined()
        expect(await chooseSolids(await filmOf('auto', { aperture: 0.1, air: true }))).toEqual({ by: 'cpu', reason: 'the CPU draws the solids, without aperture and air, which only a GPU draws, because there is no browser for the GPU' })
        await expect(chooseSolids(await filmOf('gpu'))).rejects.toThrow('--solids gpu asks for the GPU of a browser, and there is no browser')
        await expect(chooseSolids(await filmOf('auto', {}, field))).rejects.toThrow('field3d: the solids of this film have field3d, which only the GPU of a browser draws, and there is no browser')
        await expect(chooseSolids(await filmOf('auto', lamps))).rejects.toThrow('two lamps with a shadow')
        expect(await chooseSolids(await compileFilm(film((s) => { s.wait(1) })))).toBeNull()
    })

    it('is the one that the caller asks for, with no fallback', async () => {
        const frame = (await filmOf('gpu')).frame(0.5).ops[0] as { image: { gpu?: unknown; pixels?: unknown } }
        expect(frame.image.gpu).toBeDefined()
        expect(frame.image.pixels).toBeUndefined()
        const cpu = await filmOf('cpu')
        expect(cpu.frame(0.5).gpu).toBeUndefined()
        expect(await chooseSolids(cpu)).toEqual({ by: 'cpu', reason: 'the CPU draws the solids, as you asked' })
        await expect(chooseSolids(await filmOf('cpu', {}, field))).rejects.toThrow('--solids cpu asks for the CPU')
        expect(parseFilmArgs(['a.ts', '--solids', 'cpu']).solids).toBe('cpu')
        expect(() => parseFilmArgs(['a.ts', '--solids', 'both'])).toThrow('--solids must be cpu or gpu, but received both')
    })

    it('knows the scenes that the callback did not make, and keeps none of them', async () => {
        vi.stubEnv('VIZMATIC_BROWSER_EXECUTABLE_PATH', join(directory, 'none'))
        const scene = (parts: Part3D[]) => solid3d({ eye: [0, -5, 1], target: [0, 0, 0], width: 64, height: 36, detail: 1 }).add(...parts), mesh = ball(1), outside = scene([part3d(mesh, { color: '#808080' })])
        const filmed = (make: () => ReturnType<typeof solid3d>, solids: SolidsBy = 'auto') => compileFilm(film({ width: 64, height: 36, fps: 10, bloom: 0 }, (s) => { s.add(dynamic(make)); s.wait(1) }), { solids })
        const drawn = await filmed(() => scene([part3d(mesh, { color: '#808080' })]), 'gpu'), key = (time: number) => (drawn.frame(time).ops[0] as { image: { gpu: { key: string } } }).image.gpu.key
        expect(key(0.5)).toBe(key(0.5))
        for (let k = 0; k < 20; k++) drawn.frame(k / 20)
        expect(drawn.stage.solids.scenes).toEqual([])
        expect(await chooseSolids(await filmed(() => scene([part3d(mesh, { color: '#808080' })])))).toMatchObject({ by: 'cpu' })
        expect(await chooseSolids(await filmed(() => outside))).toMatchObject({ by: 'cpu' })
        await expect(chooseSolids(await filmed(() => scene(field())))).rejects.toThrow('field3d')
        expect((await filmed(() => outside, 'cpu')).frame(0.5).gpu).toBeUndefined()
    })

    it.skipIf(process.platform === 'win32')('is nobody where a browser is there and does not start', async () => {
        const starts = join(directory, 'starts')
        await browser(`#!/bin/sh\necho x >> ${JSON.stringify(starts)}\nexit 1\n`)
        const { chooseSolids: choose } = await import('../src/stage/solids')
        await expect(choose(await filmOf('auto'))).rejects.toThrow(/the browser .* is there, and it did not start, two times/)
        // It had a second try.
        const { readFile } = await import('node:fs/promises')
        expect((await readFile(starts, 'utf8')).trim().split('\n').length).toBe(2)
    })
})
