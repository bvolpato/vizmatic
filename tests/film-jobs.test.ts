import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { afterEach, describe, expect, it } from 'vitest'
import { parseFilmArgs } from '../src/film-cli'
import { autoJobs, filmParts, mainShare } from '../src/film-jobs'
import { changedInput, inputsHash, readFilmInputs, watcher } from '../src/film-inputs'
import { joinVideoParts } from '../src/video'

const FFMPEG = spawnSync('which', ['ffmpeg'], { encoding: 'utf8' }).stdout.trim()
const hasFfmpeg = FFMPEG !== '' && spawnSync('ffprobe', ['-version']).status === 0
const tempDirs: string[] = []
afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true, maxRetries: 5 })))
})

async function tempDirectory(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), 'vizmatic-film-jobs-'))
    tempDirs.push(directory)
    return directory
}

const environment = (more: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv => {
    const env: NodeJS.ProcessEnv = { ...process.env, VIZMATIC_DISABLE_NETWORK: '1', ...more }
    delete env.NODE_OPTIONS
    for (const key of Object.keys(env)) if (key.startsWith('TSX_') || key.startsWith('VITEST')) delete env[key]
    return env
}
const CLI = ['--import', `file://${resolve('node_modules/tsx/dist/loader.mjs')}`, resolve('src/cli.ts')]
const cli = (args: string[], cwd: string, more: NodeJS.ProcessEnv = {}) =>
    spawnSync(process.execPath, [...CLI, ...args], { cwd, encoding: 'utf8', env: environment(more), maxBuffer: 32 * 1024 * 1024 })

/** An FFmpeg that encodes without loss, so that two movies can be compared frame by frame. */
async function lossless(directory: string): Promise<string> {
    const path = join(directory, 'ffmpeg-lossless.sh')
    await writeFile(path, `#!/bin/bash\nargs=()\nfor arg in "$@"; do\n    [[ $last == -crf ]] && arg=0\n    args+=("$arg")\n    last=$arg\ndone\nexec ${FFMPEG} "\${args[@]}"\n`, { mode: 0o755 })
    return path
}

/** The pictures of a movie, decoded, one line for each frame with its time. */
const pictures = (path: string): string[] => {
    const result = spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v:0', '-f', 'framemd5', '-'], { encoding: 'utf8' })
    expect(result.status, result.stderr).toBe(0)
    return result.stdout.split('\n').filter((line) => line && !line.startsWith('#'))
}
const captions = (path: string): string => spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:s:0', '-f', 'srt', '-'], { encoding: 'utf8' }).stdout

/** What a player sees of a movie: its streams, its chapters and its title, without what the size of the file changes. */
function described(path: string): unknown {
    const said = JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_streams', '-show_chapters', '-show_format', '-of', 'json', path], { encoding: 'utf8' }).stdout)
    for (const part of [said.format, ...said.streams]) for (const key of ['filename', 'size', 'bit_rate']) delete part[key]
    return said
}

/** A film in which every frame differs, with a chapter in the middle of a part and captions over a seam. */
const movingFilm = (more = '') => `import { readFileSync } from 'node:fs'
import { circle, film, text } from 'vizmatic/stage'
const { color } = JSON.parse(readFileSync(new URL('../color.json', import.meta.url), 'utf8'))
${more}
export default film({ title: 'Moving', fps: 10, width: 320, height: 180, bloom: 0.5 }, (s) => {
    s.chapter('Opening')
    s.add(text('A film in parts', { size: 24 }).at(0, -60))
    const dot = s.add(circle(20, { fill: color, stroke: null }).glow(6, color))
    s.update(dot, (node, time) => { ${more ? 'each(time); ' : ''}node.at(-120 + time * 35.7, 10 * Math.sin(time * 3)) })
    s.caption('Over the first seam', 2)
    s.wait(1.75)
    s.chapter('Middle')
    s.caption('To the end', 2)
    s.wait(4.85)
})
`
async function project(more = ''): Promise<{ directory: string; folder: string }> {
    const directory = await tempDirectory(), folder = join(directory, 'film')
    await mkdir(folder)
    await writeFile(join(directory, 'color.json'), '{ "color": "yellow" }')
    await writeFile(join(folder, 'package.json'), '{ "type": "module" }')
    await writeFile(join(folder, 'moving.ts'), movingFilm(more))
    return { directory, folder }
}
const base = ['film', 'moving.ts', '--out', 'out', '--quality', 'draft', '--workers', '2', '--backend', 'cpu', '--encoder', 'libx264', '--json']
const output = (stdout: string) => JSON.parse(stdout).films[0].outputs[0]

describe('the parts of a movie', () => {
    it.each([[1200, 60], [19_131, 60], [66, 10], [61, 60], [14_400, 24], [5, 30], [2_000, 29], [100_000, 120]])('cover the %i frames of a movie at %i fps once, at times that FFmpeg can hold', (count, fps) => {
        const parts = filmParts(count, fps)
        let next = 0
        for (const part of parts) {
            expect(part.first).toBe(next)
            expect(part.count).toBeGreaterThan(0)
            next += part.count
        }
        expect(next).toBe(count)
        // FFmpeg takes the length of a part in microseconds. A length with a rest would move the frames of a long movie.
        for (const part of parts.slice(0, -1)) expect(Number.isInteger(part.count * 1_000_000 / fps)).toBe(true)
        // A part is short enough to balance the workers, and long enough to be worth a start of the encoder.
        for (const part of parts) expect(part.count).toBeLessThanOrEqual(340)
        for (const part of parts.slice(0, -1)) expect(part.count).toBeGreaterThanOrEqual(Math.min(fps / 2, count) * 0.9)
    })

    it('are as many at a time as the cores and the memory hold', () => {
        const laptop = { cores: 18, memory: 64 * 1024 ** 3, free: 50 * 1024 ** 3 }
        const hd = { width: 1920, height: 1080, backend: 'cpu' as const, float: false, motionBlur: 1 }
        const uhd = { width: 3840, height: 2160, backend: 'gpu' as const, float: true, motionBlur: 1 }
        expect(autoJobs(hd, 60, laptop)).toBe(6)
        // Five processes of a film in half floats at 4K took about 30 GB, and half of the memory is for the rest of the machine.
        expect(autoJobs(uhd, 60, laptop)).toBe(5)
        expect(autoJobs(uhd, 60, { ...laptop, free: 10 * 1024 ** 3 })).toBe(1)
        expect(autoJobs(uhd, 60, { ...laptop, memory: 16 * 1024 ** 3, free: 16 * 1024 ** 3 })).toBe(1)
        // Never more than the cores feed, and a short movie does not start processes that have no second part.
        expect(autoJobs(hd, 60, { ...laptop, cores: 4 })).toBe(1)
        expect(autoJobs(hd, 5, laptop)).toBe(2)
    })

    it('are of use only where the main thread of one process is the limit', () => {
        // Measured at 1080p: a frame of solids, and a frame of soft light, with 12 raster threads.
        const solids = { main: 1167, raster: 522 }, light = { main: 4.9, raster: 388 }
        expect(mainShare([solids, solids], 12)).toBe(1)
        expect(mainShare([light, light], 12)).toBe(0)
        // A film with a few heavy frames spends most of its time in them.
        expect(mainShare([light, light, light, solids], 12)).toBeGreaterThan(0.9)
        // With one raster thread, the raster is the limit of both.
        expect(mainShare([{ main: 10, raster: 20 }], 1)).toBe(0)
        expect(mainShare([], 12)).toBe(0)
    })

    it('need a number of processes or auto, and an MP4', () => {
        expect(parseFilmArgs(['a.ts', '--jobs', '4']).jobs).toBe(4)
        expect(parseFilmArgs(['a.ts', '--jobs', 'auto']).jobs).toBe('auto')
        for (const wrong of ['0', '-1', '1.5', 'all']) expect(() => parseFilmArgs(['a.ts', '--jobs', wrong])).toThrow(`--jobs is auto, or how many processes render the movie at a time, such as 4, but received ${wrong}`)
    })
})

describe('what a film is made from', () => {
    it('is each module and each file that it reads, also outside its folder, and a change of one is named', async () => {
        const { directory, folder } = await project()
        await writeFile(join(folder, 'part.ts'), 'export const word = "one"\n')
        const file = join(folder, 'reader.ts')
        await writeFile(file, 'import { word } from "./part"\nexport default word\n')
        const reads = new Set<string>()
        const fs = await import('node:fs')
        const { readFileSync } = fs.default
        await watcher(reads)(async () => {
            // A film reads a file by a path, by a URL, and with a promise.
            fs.readFileSync(join(directory, 'color.json'))
            await fs.promises.readFile(new URL(`file://${join(folder, 'package.json')}`))
        })
        // The watch leaves the functions as they were.
        expect(fs.default.readFileSync).toBe(readFileSync)
        fs.readFileSync(join(folder, 'moving.ts'))
        const inputs = (await readFilmInputs(file, reads))!
        expect(Object.keys(inputs.files).sort()).toEqual(['../color.json', 'package.json', 'part.ts', 'reader.ts'])
        expect(await changedInput(file, inputs)).toBeUndefined()
        await writeFile(join(directory, 'color.json'), '{ "color": "red" }')
        expect(await changedInput(file, inputs)).toBe('../color.json changed')
        expect(inputsHash((await readFilmInputs(file, reads))!)).not.toBe(inputsHash(inputs))
        await rm(join(folder, 'part.ts'))
        await writeFile(join(directory, 'color.json'), '{ "color": "yellow" }')
        expect(await changedInput(file, inputs)).toBe('part.ts is gone')
        // A film that cannot be bundled has no list, so nothing is taken from an earlier run.
        expect(await readFilmInputs(file, reads)).toBeUndefined()
    })
})

describe.skipIf(!hasFfmpeg || process.platform === 'win32')('a movie in parts', () => {
    it('has the frames, the times, the sound, the captions and the chapters of a movie of one process, for any number of jobs', async () => {
        const { directory, folder } = await project()
        const ffmpeg = await lossless(directory)
        spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', join(folder, 'tone.wav')])
        const run = (name: string, ...more: string[]) => {
            const result = cli([...base, '--name', name, '--motion-blur', '2', '--dither', '--audio', 'tone.wav', '--ffmpeg', ffmpeg, ...more], folder)
            expect(result.status, result.stderr).toBe(0)
            return output(result.stdout)
        }
        const out = (name: string) => join(folder, 'out', `${name}.mp4`)
        const one = run('one'), three = run('three', '--jobs', '3')
        expect(one.frameCount).toBe(66)
        expect(one).not.toHaveProperty('parts')
        expect(three).toMatchObject({ frameCount: 66, duration: 6.6, jobs: 3, parts: 13, keptParts: 0, backend: 'cpu', encoder: 'libx264' })
        expect(pictures(out('three'))).toEqual(pictures(out('one')))
        expect(described(out('three'))).toEqual(described(out('one')))
        expect((described(out('three')) as { chapters: { tags: { title: string } }[] }).chapters.map((chapter) => chapter.tags.title)).toEqual(['Opening', 'Middle'])
        expect(captions(out('three'))).toBe(captions(out('one')))
        expect(captions(out('three'))).toContain('Over the first seam')
        // Auto is one process or some, by the machine and by the film. The movie is the same.
        run('auto', '--jobs', 'auto')
        expect(pictures(out('auto'))).toEqual(pictures(out('one')))
        // The parts depend on the film alone, so another number of jobs gives the same bytes. Nothing stays beside the movie.
        run('two', '--jobs', '2')
        expect((await readFile(out('two'))).equals(await readFile(out('three')))).toBe(true)
        expect((await readdir(join(folder, 'out'))).filter((name) => name.startsWith('.'))).toEqual([])

        // A range and another frame rate: the parts count from the start of the range.
        const ranged = run('range-one', '--range', '1.23:5.9', '--fps', '12')
        expect(run('range-two', '--range', '1.23:5.9', '--fps', '12', '--jobs', '2')).toMatchObject({ frameCount: ranged.frameCount, jobs: 2, parts: 10 })
        expect(pictures(out('range-two'))).toEqual(pictures(out('range-one')))
        expect(described(out('range-two'))).toEqual(described(out('range-one')))
        expect(captions(out('range-two'))).toBe(captions(out('range-one')))
        // The sound starts with the range: the tone of 4 seconds ends 2.77 seconds into a movie that starts at 1.23.
        const samples = [...new Int16Array(Uint8Array.from(spawnSync('ffmpeg', ['-v', 'error', '-i', out('range-two'), '-map', '0:a', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 24 }).stdout).buffer)]
        expect(Math.max(...samples.flatMap((sample, index) => (Math.abs(sample) > 500 ? [index] : []))) / 8000).toBeCloseTo(2.77, 1)
    }, 300_000)

    it('renders each look as a movie of its own, and refuses a command that writes no MP4', async () => {
        const { folder } = await project()
        const looks = cli([...base, '--look', 'midnight,paper', '--format', 'mp4,png', '--jobs', '2'], folder)
        expect(looks.status, looks.stderr).toBe(0)
        const movies = JSON.parse(looks.stdout).films[0].outputs.filter((made: { format: string }) => made.format === 'mp4')
        expect(movies.map((made: { look: string; parts: number }) => [made.look, made.parts])).toEqual([['midnight', 13], ['paper', 13]])
        expect(pictures(join(folder, 'out', 'moving_midnight.mp4'))).not.toEqual(pictures(join(folder, 'out', 'moving_paper.mp4')))
        const webm = cli([...base, '--format', 'webm,gif', '--jobs', '2'], folder)
        expect(webm.status).toBe(1)
        expect(webm.stderr).toContain('--jobs renders an MP4 in parts, and this command writes webm and gif. Leave --jobs out, or add --format mp4.')
        const still = cli([...base, '--frame', '1', '--jobs', '2'], folder)
        expect(still.stderr).toContain('--jobs renders an MP4 in parts, and this command writes stills.')
    }, 120_000)

    it('continues with the parts that are done after a stop, leaves no process, and starts again when a file of the film changed', async () => {
        // Each frame of a worker takes a while, and a file makes the last parts very slow. So the run stops with some parts done.
        const slow = `import { existsSync } from 'node:fs'
const each = (time) => { if (process.argv[2] === 'film-worker') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, time > 3.95 && existsSync('slow') ? 1000 : 60) }
`
        const { directory, folder } = await project(slow)
        const args = [...base, '--name', 'stopped', '--jobs', '2']
        const parts = join(folder, 'out', '.stopped.mp4.parts')
        const done = async () => (await readdir(parts).catch(() => [])).filter((name) => /^\d+\.mp4$/.test(name))
        const child = spawn(process.execPath, [...CLI, ...args.filter((arg) => arg !== '--json')], { cwd: folder, env: environment(), stdio: ['ignore', 'ignore', 'pipe'] })
        let stderr = ''
        child.stderr.on('data', (chunk) => { stderr += chunk })
        const closed = new Promise<number | null>((end) => child.once('close', end))
        for (let i = 0; i < 1500 && (await done()).length < 1; i++) await wait(20)
        await writeFile(join(folder, 'slow'), '')
        const workers = spawnSync('pgrep', ['-P', String(child.pid)], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean)
        expect(workers.length).toBeGreaterThanOrEqual(2)
        child.kill('SIGTERM')
        expect(await closed).toBe(130)
        for (const pid of workers) expect(spawnSync('ps', ['-p', pid]).status, pid).not.toBe(0)
        const kept = await done()
        expect(kept.length).toBeGreaterThan(0)
        expect(kept.length).toBeLessThan(13)
        expect(stderr).toContain(`Video export was aborted. ${kept.length} of 13 parts are done, and the same command goes on from there.`)
        expect(existsSync(join(folder, 'out', 'stopped.mp4'))).toBe(false)

        await rm(join(folder, 'slow'))
        // A part that a power cut spoiled is made again. The other parts stay.
        await writeFile(join(parts, kept[0]!), (await readFile(join(parts, kept[0]!))).subarray(0, 900))
        const second = cli(args, folder)
        expect(second.status, second.stderr).toBe(0)
        expect(output(second.stdout)).toMatchObject({ parts: 13, keptParts: kept.length - 1, frameCount: 66 })
        expect(existsSync(parts)).toBe(false)
        const whole = cli([...base, '--name', 'whole', '--jobs', '2'], folder)
        expect(whole.status, whole.stderr).toBe(0)
        expect((await readFile(join(folder, 'out', 'stopped.mp4'))).equals(await readFile(join(folder, 'out', 'whole.mp4')))).toBe(true)

        // The parts of another film are of no use: here the color file that the film reads is another one.
        await mkdir(parts)
        for (const name of kept) await writeFile(join(parts, name), 'a part of another film')
        await writeFile(join(parts, 'plan.json'), JSON.stringify({ key: 'another request', plan: { count: 66, fps: 10 } }))
        await writeFile(join(directory, 'color.json'), '{ "color": "red" }')
        const third = cli(args, folder)
        expect(third.status, third.stderr).toBe(0)
        expect(output(third.stdout)).toMatchObject({ parts: 13, keptParts: 0 })
        // A run of one process needs no parts, so it removes those of a run that stopped. It leaves those of a run that is at work.
        await mkdir(parts)
        await writeFile(join(parts, 'lock'), String(process.pid))
        expect(cli(args, folder).stderr).toContain(`Process ${process.pid} renders stopped.mp4 in parts too. Wait for it to end, or give this run another output name.`)
        expect(cli([...base, '--name', 'stopped'], folder).status).toBe(0)
        expect(existsSync(parts)).toBe(true)
        await rm(join(parts, 'lock'))
        expect(cli([...base, '--name', 'stopped'], folder).status).toBe(0)
        expect(existsSync(parts)).toBe(false)
    }, 300_000)

    it('names the part of a frame that fails, keeps the parts that are done, and leaves the movie of before', async () => {
        const { folder } = await project(`const each = (time) => { if (time > 4.21 && time < 4.29) throw new Error('the frame at 4.25 has no picture') }\n`)
        await mkdir(join(folder, 'out'))
        await writeFile(join(folder, 'out', 'moving.mp4'), 'the movie of before')
        const film = (await readFile(join(folder, 'moving.ts'), 'utf8')).replace("s.update(dot", 's.wait(0)\n    s.update(dot')
        await writeFile(join(folder, 'moving.ts'), film)
        const failed = cli([...base, '--fps', '20', '--jobs', '2'], folder)
        expect(failed.status).toBe(1)
        expect(failed.stderr).toMatch(/The part from 4\.00 s to 4\.50 s failed: the frame at 4\.25 has no picture/)
        expect(await readFile(join(folder, 'out', 'moving.mp4'), 'utf8')).toBe('the movie of before')
    }, 120_000)

    it('makes no movie of two films: a file that changes while the parts are rendered stops the run', async () => {
        const { directory, folder } = await project(`import { writeFileSync } from 'node:fs'
let frames = 0
const each = () => { if (process.argv[2] === 'film-worker' && ++frames === 30) writeFileSync('../color.json', '{ "color": "green" }') }
`)
        const result = cli([...base, '--jobs', '2'], folder)
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('../color.json changed while the film was rendered, so its parts can be of two films, and they are removed. Run the command again.')
        expect(await readdir(join(folder, 'out'))).toEqual([])
        expect(await readFile(join(directory, 'color.json'), 'utf8')).toContain('green')
    }, 120_000)

    it('finishes when the system ends a worker, and renders its part again', async () => {
        // The film ends its own process one time. The compile and the probe of a worker take fewer frames than the count here.
        const { folder } = await project(`import { existsSync, writeFileSync } from 'node:fs'
let frames = 0
const each = () => {
    if (process.argv[2] === 'film-worker' && ++frames > 30 && !existsSync('ended')) { writeFileSync('ended', ''); process.kill(process.pid, 'SIGKILL') }
}
`)
        await writeFile(join(folder, 'ended'), '')
        const whole = cli([...base, '--name', 'whole', '--jobs', '2'], folder)
        expect(whole.status, whole.stderr).toBe(0)
        await rm(join(folder, 'ended'))
        const result = cli([...base, '--name', 'ended', '--jobs', '2'], folder)
        expect(existsSync(join(folder, 'ended'))).toBe(true)
        expect(result.status, result.stderr).toBe(0)
        expect((await readFile(join(folder, 'out', 'ended.mp4'))).equals(await readFile(join(folder, 'out', 'whole.mp4')))).toBe(true)
        // A frame that ends each worker ends the run too, and the message says where.
        await writeFile(join(folder, 'moving.ts'), movingFilm("const each = (time) => { if (process.argv[2] === 'film-worker' && time > 4.02 && time < 4.08) process.kill(process.pid, 'SIGKILL') }"))
        const failed = cli([...base, '--name', 'failed', '--fps', '20', '--jobs', '2'], folder)
        expect(failed.status).toBe(1)
        expect(failed.stderr).toMatch(/The part from 4\.00 s to 4\.50 s failed: A worker ended with the signal SIGKILL/)
    }, 120_000)

    it('does not join parts that a player would not decode as one movie, or that miss a frame', async () => {
        const directory = await tempDirectory()
        const part = (name: string, frames: number, ...more: string[]) => {
            const path = join(directory, name)
            const made = spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=64x64:rate=10:duration=${frames / 10}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ...more, path], { encoding: 'utf8' })
            expect(made.status, made.stderr).toBe(0)
            return { path, frames }
        }
        const first = part('a.mp4', 20), same = part('b.mp4', 15), other = part('c.mp4', 15, '-refs', '1', '-bf', '0')
        const movie = join(directory, 'movie.mp4')
        await writeFile(movie, 'the movie of before')
        await expect(joinVideoParts({ parts: [first, other], fps: 10, outputPath: movie })).rejects.toThrow('The part c.mp4 has other decoder settings than a.mp4')
        await expect(joinVideoParts({ parts: [first, { ...same, frames: 16 }], fps: 10, outputPath: movie })).rejects.toThrow('The part b.mp4 is not whole: expected 16 frames at 10 fps, found 15; missing frame 15')
        expect(await readFile(movie, 'utf8')).toBe('the movie of before')
        expect((await joinVideoParts({ parts: [first, same], fps: 10, outputPath: movie })).frameCount).toBe(35)
        expect(pictures(movie).length).toBe(35)
        expect((await readdir(directory)).sort()).toEqual(['a.mp4', 'b.mp4', 'c.mp4', 'movie.mp4'])
    }, 60_000)
})
