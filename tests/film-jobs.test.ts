import { spawn, spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { soundThatACodecRaises } from './aac-fixture'
import { afterEach, describe, expect, it } from 'vitest'
import { parseFilmArgs } from '../src/film-cli'
import { bestJobs, filmParts, mostJobs } from '../src/film-jobs'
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
    it.each([[1200, 60], [19_131, 60], [66, 10], [61, 60], [14_400, 24], [5, 30], [2_000, 29], [100_000, 120]])('cover the %i frames of a movie at %i fps once', (count, fps) => {
        const parts = filmParts(count, fps)
        let next = 0
        for (const part of parts) {
            expect(part.first).toBe(next)
            expect(part.count).toBeGreaterThan(0)
            next += part.count
        }
        expect(next).toBe(count)
        // A part is short enough to balance the workers, and long enough to be worth a start of the encoder.
        for (const part of parts) expect(part.count).toBeLessThanOrEqual(340)
        for (const part of parts.slice(0, -1)) expect(part.count).toBeGreaterThanOrEqual(Math.min(fps / 2, count) * 0.9)
    })

    it('are as many at a time as the cores and the memory hold', () => {
        const laptop = { cores: 18, memory: 64 * 1024 ** 3, free: 50 * 1024 ** 3, load: 0 }
        const hd = { width: 1920, height: 1080, backend: 'cpu' as const, float: false, motionBlur: 1 }
        const uhd = { width: 3840, height: 2160, backend: 'gpu' as const, float: true, motionBlur: 1 }
        expect(mostJobs(hd, 60, laptop)).toBe(6)
        // Five processes of a film in half floats at 4K took about 30 GB, and half of the memory is for the rest of the machine.
        expect(mostJobs(uhd, 60, laptop)).toBe(5)
        expect(mostJobs(uhd, 60, { ...laptop, free: 10 * 1024 ** 3 })).toBe(1)
        expect(mostJobs(uhd, 60, { ...laptop, memory: 16 * 1024 ** 3, free: 16 * 1024 ** 3 })).toBe(1)
        // Never more than the cores feed, and a short movie does not start processes that have no second part.
        expect(mostJobs(hd, 60, { ...laptop, cores: 4 })).toBe(1)
        expect(mostJobs(hd, 5, laptop)).toBe(2)
    })

    it('are one process when more would save little time: the frames, the start of a worker, the encoder and the load say it', () => {
        const machine = { cores: 18, memory: 64 * 1024 ** 3, free: 50 * 1024 ** 3, load: 0 }
        const hd = (count: number) => ({ width: 1920, height: 1080, count, quality: 'standard' as const })
        // Measured at 1080p: frames of solids, of soft light, and of two films of the examples. The last number is the start in milliseconds.
        const solids = [{ main: 1167, raster: 522 }], light = [{ main: 4.9, raster: 388 }], figure = [{ main: 18, raster: 22 }]
        expect(bestJobs(hd(1200), solids, 12, 12_000, 6, machine)).toBe(6)
        expect(bestJobs(hd(1200), light, 12, 12_000, 6, machine)).toBe(1)
        // A film of 30 seconds whose frames take 6 ms is made before a second process is at work.
        expect(bestJobs(hd(900), [{ main: 6, raster: 40 }], 12, 1500, 6, machine)).toBe(1)
        // The same frames in a film of an hour are worth it, but for the encoder, which is then the limit.
        expect(bestJobs(hd(216_000), figure, 12, 1500, 6, machine)).toBeGreaterThan(1)
        expect(bestJobs({ ...hd(216_000), quality: 'master' }, [{ main: 12, raster: 12 }], 12, 1500, 6, { ...machine, cores: 4 })).toBe(1)
        // Two encoders share the cores, so two processes are no faster than one for frames that the encoder is slower at.
        const quick = [{ main: 6, raster: 12 }]
        expect(bestJobs({ ...hd(216_000), quality: 'draft' }, quick, 12, 1500, 2, machine)).toBe(2)
        expect(bestJobs({ ...hd(216_000), quality: 'master' }, quick, 12, 1500, 2, machine)).toBe(1)
        // A start that takes longer than the frames, and a machine that other programs use.
        expect(bestJobs(hd(3120), [{ main: 26, raster: 30 }], 12, 521, 6, machine)).toBe(6)
        expect(bestJobs(hd(3120), [{ main: 26, raster: 30 }], 12, 60_000, 6, machine)).toBe(1)
        // paxos of the examples at high, which six processes made in 30 to 36 seconds and one in 45.
        expect(bestJobs({ ...hd(3336), quality: 'high' }, [{ main: 6.7, raster: 46 }], 12, 261, 6, { ...machine, load: 20 })).toBe(1)
        expect(bestJobs(hd(1200), solids, 12, 12_000, 6, { ...machine, load: 40 })).toBeGreaterThan(3)
        // A film with a few heavy frames spends most of its time in them.
        expect(bestJobs(hd(1200), [...light, ...light, ...light, ...solids], 12, 1000, 6, machine)).toBeGreaterThan(3)
    })

    it('need a number of processes or auto, and an MP4', () => {
        expect(parseFilmArgs(['a.ts', '--jobs', '4']).jobs).toBe(4)
        expect(parseFilmArgs(['a.ts', '--jobs', 'auto']).jobs).toBe('auto')
        for (const wrong of ['0', '-1', '1.5', '1e1', 'all']) expect(() => parseFilmArgs(['a.ts', '--jobs', wrong])).toThrow(`--jobs is auto, or how many processes render the movie at a time, such as 4, but received ${wrong}`)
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
        // The true peak of the sound is read for each movie. A codec that raises it over -1.5 dBFS takes nothing from the sound of a
        // film that did not ask for it, in one part and in some.
        expect(three.truePeak).toBe(one.truePeak)
        await soundThatACodecRaises(join(folder, 'noise.wav'), 6.6, -1.5)
        const loud = run('loud', '--audio', 'noise.wav'), loudParts = run('loud-parts', '--audio', 'noise.wav', '--jobs', '2')
        expect(loud.truePeak).toBeGreaterThan(-1.45)
        expect(loudParts.truePeak).toBe(loud.truePeak)
        for (const movie of [loud, loudParts]) expect(movie).not.toHaveProperty('soundLowered')
        const held = run('held', '--audio', 'noise.wav', '--audio-peak', '-1.5'), heldParts = run('held-parts', '--audio', 'noise.wav', '--audio-peak', '-1.5', '--jobs', '2')
        expect(held.truePeak).toBeLessThan(-1.44)
        expect(held.soundLowered).toBeGreaterThan(0)
        expect(heldParts).toMatchObject({ truePeak: held.truePeak, soundLowered: held.soundLowered })
        expect(described(out('held-parts'))).toEqual(described(out('held')))
        expect(one).not.toHaveProperty('parts')
        expect(three).toMatchObject({ frameCount: 66, duration: 6.6, jobs: 3, parts: 13, backend: 'cpu', encoder: 'libx264' })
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

    it.each(['SIGTERM', 'SIGINT'] as const)('leaves no process and no part after %s, and the folder of a run that was killed goes away', async (signal) => {
        const { folder } = await project(`const each = (time) => { if (process.argv[2] === 'film-worker') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, time > 3.95 ? 250 : 40) }
`)
        const args = [...base.filter((arg) => arg !== '--json'), '--name', 'stopped', '--jobs', '2'], out = join(folder, 'out')
        const parts = async () => (await readdir(out).catch(() => [])).filter((name) => name.startsWith('.stopped.mp4.parts-'))
        const run = async (signal: NodeJS.Signals) => {
            const child = spawn(process.execPath, [...CLI, ...args], { cwd: folder, env: environment(), stdio: ['ignore', 'ignore', 'pipe'] })
            let stderr = ''
            child.stderr.on('data', (chunk) => { stderr += chunk })
            const closed = new Promise<number | null>((end) => child.once('close', end))
            const own = async () => (await parts()).find((name) => name.includes(`parts-${child.pid}-`))
            for (let i = 0; i < 1500; i++) {
                const name = await own()
                if (name && (await readdir(join(out, name)).catch(() => [])).some((file) => /^\d+\.mp4$/.test(file))) break
                await wait(20)
            }
            const workers = spawnSync('pgrep', ['-P', String(child.pid)], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean)
            expect(workers.length).toBeGreaterThanOrEqual(2)
            child.kill(signal)
            const code = await closed
            return { code, stderr, workers }
        }
        // A run that is killed cannot clean up. Its workers end with it, and its folder stays. The next run removes it, also in one process.
        const killed = await run('SIGKILL')
        for (let i = 0; i < 300 && killed.workers.some((pid) => spawnSync('ps', ['-p', pid]).status === 0); i++) await wait(50)
        for (const pid of killed.workers) expect(spawnSync('ps', ['-p', pid]).status, pid).not.toBe(0)
        const left = await parts()
        expect(left).toHaveLength(1)
        if (signal === 'SIGINT') {
            const one = cli(['film', 'moving.ts', '--out', 'out', '--name', 'stopped', '--quality', 'draft', '--backend', 'cpu', '--encoder', 'libx264', '--range', '0:0.3', '--json'], folder)
            expect(one.status, one.stderr).toBe(0)
            expect(await parts()).toEqual([])
            await rm(join(out, 'stopped.mp4'))
        }
        // The folder of a run that is still there is not touched.
        await mkdir(join(out, `.stopped.mp4.parts-${process.pid}-other`))
        const stopped = await run(signal)
        expect(stopped.code).toBe(130)
        expect(stopped.stderr).toContain('Video export was aborted.')
        for (const pid of stopped.workers) expect(spawnSync('ps', ['-p', pid]).status, pid).not.toBe(0)
        expect(await parts()).toEqual([`.stopped.mp4.parts-${process.pid}-other`])
        expect(existsSync(join(out, 'stopped.mp4'))).toBe(false)
    }, 300_000)

    it('names the part of a frame that fails, leaves no part, and leaves the movie of before', async () => {
        const { folder } = await project(`const each = (time) => { if (time > 4.21 && time < 4.29) throw new Error('the frame at 4.25 has no picture') }\n`)
        await mkdir(join(folder, 'out'))
        await writeFile(join(folder, 'out', 'moving.mp4'), 'the movie of before')
        const film = (await readFile(join(folder, 'moving.ts'), 'utf8')).replace("s.update(dot", 's.wait(0)\n    s.update(dot')
        await writeFile(join(folder, 'moving.ts'), film)
        const failed = cli([...base, '--fps', '20', '--jobs', '2'], folder)
        expect(failed.status).toBe(1)
        expect(failed.stderr).toMatch(/The part from 4\.00 s to 4\.50 s failed: the frame at 4\.25 has no picture/)
        expect(await readFile(join(folder, 'out', 'moving.mp4'), 'utf8')).toBe('the movie of before')
        expect(await readdir(join(folder, 'out'))).toEqual(['moving.mp4'])
    }, 120_000)

    it.each([
        ['a random number with no seed', `const color2 = Math.random() < 2 ? '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0') : ''\n`, 'color2'],
        ['a chapter that a process names itself', '', '`${process.pid}`'],
        ['a file that changes before a worker loads it', `import { renameSync, writeFileSync } from 'node:fs'\nif (process.argv[2] === 'film-worker') { writeFileSync('../color.json.' + process.pid, '{ "color": "green" }'); renameSync('../color.json.' + process.pid, '../color.json') }\nconst again = JSON.parse(readFileSync(new URL('../color.json', import.meta.url), 'utf8')).color\n`, 'again'],
    ])('stops when a worker has another film: %s', async (what, more, value) => {
        const { folder } = await project(`${more}const each = () => {}\n`)
        const source = await readFile(join(folder, 'moving.ts'), 'utf8')
        await writeFile(join(folder, 'moving.ts'), what.includes('chapter') ? source.replace("s.chapter('Middle')", `s.chapter(${value})`) : source.replace('fill: color,', `fill: ${value},`))
        const result = cli([...base, '--jobs', '2'], folder)
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('A process of the render compiled another film than the command did')
        expect(result.stderr).toContain('a file of the film that changed during the render, a random number with no seed, the clock, and a variable of the environment')
        expect(await readdir(join(folder, 'out'))).toEqual([])
        // One process has one film, whatever it is.
        expect(cli(base, folder).status).toBe(0)
    }, 120_000)

    /** A save of an editor: another process reads the file of before or the new one, and never a half of it. */
    const save = (path: string, content: string) => `writeFileSync(${path} + process.pid, ${content}); renameSync(${path} + process.pid, ${path})`
    const OWN = `import { readFileSync as read, existsSync, renameSync, writeFileSync } from 'node:fs'
const own = 'moving.ts', color2 = '../color.json'
const worker = process.argv[2] === 'film-worker'
// The three frames that each process compares have nothing of it.
const compared = (time) => [0.726, 3.3, 5.874].some((moment) => Math.abs(time - moment) < 0.04)
let frames = 0
`
    it('is not stopped by a comment that changes nothing', async () => {
        const { folder } = await project(`${OWN}const each = () => { if (worker && ++frames === 30) { ${save('own', "read(own, 'utf8') + '// a comment that the author adds in the render\\n'")} } }
`)
        const kept = cli([...base, '--jobs', '2'], folder)
        expect(kept.status, kept.stderr).toBe(0)
        expect(await readFile(join(folder, 'moving.ts'), 'utf8')).toMatch(/\}\)\n(?:\/\/ a comment that the author adds in the render\n)+$/)
    }, 120_000)

    const PLACE = '10 * Math.sin(time * 3)', CAUSE = 'The likely causes are a file of the film that changed during the render, a random number with no seed, the clock, and a variable of the environment.'
    const REST = /Two parts of the movie do not fit: the frame at \d\.\d\d s is not the same in the part before it and in its own part\./
    it.each([
        ['a random number in frames that no process compares', `const shift = Math.random() * 60
const each = () => {}
`, `(compared(time) ? 0 : shift)`, REST, CAUSE],
        ['a random number for each frame', `const each = () => {}
`, `(compared(time) ? 0 : Math.random() * 60)`, REST, CAUSE],
        // The worker that is left waits for the new one, which has another film.
        ['a save, and a worker that is lost and loads it', `const SHIFT = 0
const each = () => {
    if (!worker || ++frames <= 40) return
    if (SHIFT > 0) writeFileSync('loaded', '')
    else if (!existsSync('ended')) { ${save('own', "read(own, 'utf8').replace('SHIFT = 0', 'SHIFT = 40')")}; writeFileSync('ended', ''); process.kill(process.pid, 'SIGKILL') }
    else for (let i = 0; i < 100 && !existsSync('loaded'); i++) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
}
`, '(compared(time) ? 0 : SHIFT)', REST, CAUSE],
        ['a file that the frames read', `const each = () => { if (worker && ++frames === 30) { ${save('color2', `'{ "color": "green" }'`)} } }
`, `(read(color2, 'utf8').includes('green') ? 20 : 0)`, /A frame of the film, at \d\.\d\d s, is not what it was at the start of the render\.|Two parts of the movie do not fit/, CAUSE],
        ['a file that only frames inside the parts read', `const each = () => { if (worker && ++frames === 30) { ${save('color2', `'{ "color": "green" }'`)} } }
`, `(compared(time) && read(color2, 'utf8').includes('green') ? 20 : 0)`, /A frame of the film, at \d\.\d\d s, is not what it was at the start of the render\./, CAUSE],
        ['a frame that depends on the frames before it', `let last = 0, step = 0\nconst each = (time) => { step = Math.min(1, Math.abs(time - last)); last = time }\n`, `(step * 20)`, /This film cannot render in parts: the picture of its frame at \d\.\d\d s depends on the frames that were drawn before it/, 'leave out --jobs, or pass --jobs 1.'],
    ])('stops when the parts do not fit: %s', async (_what, more, place, said, cause) => {
        const { folder } = await project(`${OWN}${more}`)
        await writeFile(join(folder, 'moving.ts'), (await readFile(join(folder, 'moving.ts'), 'utf8')).replace(PLACE, place))
        const result = cli([...base, '--jobs', '2'], folder)
        expect(result.status).toBe(1)
        expect(result.stderr).toMatch(said)
        expect(result.stderr).toContain(cause)
        expect(await readdir(join(folder, 'out'))).toEqual([])
    }, 120_000)

    it('compares two parts that were rendered at the same time', async () => {
        // Each worker waits until both have the film, and then each one takes its time for its part.
        const { folder } = await project(`${OWN}import { readdirSync } from 'node:fs'
const sleep = (time) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, time)
if (worker) writeFileSync('loaded.' + process.pid, '')
for (let i = 0; worker && i < 200 && readdirSync('.').filter((name) => name.startsWith('loaded.')).length < 2; i++) sleep(50)
const shift = Math.random() * 60
const each = () => { if (worker && ++frames > 12) sleep(100) }
`)
        await writeFile(join(folder, 'moving.ts'), (await readFile(join(folder, 'moving.ts'), 'utf8')).replace(PLACE, '(compared(time) ? 0 : shift)'))
        const result = cli([...base, '--range', '0:1', '--jobs', '2'], folder)
        expect(result.status).toBe(1)
        expect(result.stderr).toContain('Two parts of the movie do not fit: the frame at 0.50 s')
    }, 120_000)

    it('replaces a worker that is lost, and renders its part again two times at most', async () => {
        // The film ends its own process one time. The compile and the probe of a worker take fewer frames than the count here.
        const lose = (how: string) => `import { existsSync, writeFileSync } from 'node:fs'
import { GpuUnavailableError } from ${JSON.stringify(resolve('src/stage/gpu-raster.ts'))}
let frames = 0
const each = () => {
    if (process.argv[2] === 'film-worker' && ++frames > 40 && !existsSync('ended')) { writeFileSync('ended', ''); ${how} }
}
`
        const { folder } = await project(lose(`process.kill(process.pid, 'SIGKILL')`))
        await writeFile(join(folder, 'ended'), '')
        const whole = cli([...base, '--name', 'whole', '--jobs', '2'], folder)
        expect(whole.status, whole.stderr).toBe(0)
        for (const [name, how] of [['killed', `process.kill(process.pid, 'SIGKILL')`], ['browser', `throw new GpuUnavailableError('The browser of the GPU renderer ended')`], ['left', 'process.exit(0)']] as const) {
            await rm(join(folder, 'ended'))
            await writeFile(join(folder, 'moving.ts'), movingFilm(lose(how)))
            const result = spawnSync(process.execPath, [...CLI, ...base.filter((arg) => arg !== '--json'), '--name', name, '--jobs', '2'], { cwd: folder, encoding: 'utf8', env: environment() })
            expect(existsSync(join(folder, 'ended'))).toBe(true)
            expect(result.status, result.stderr).toBe(0)
            // The line of the progress counts the workers that are there, and a new one took the place.
            expect(result.stderr.trim().split('\n').filter((line) => line.includes('part 13/13')).at(-1)).toMatch(/part 13\/13 {2}2 jobs$/)
            expect((await readFile(join(folder, 'out', `${name}.mp4`))).equals(await readFile(join(folder, 'out', 'whole.mp4')))).toBe(true)
        }
        // A frame that ends each worker ends the run too, after three tries, and the message says where and what to do.
        for (const [how, said] of [
            [`process.kill(process.pid, 'SIGKILL')`, 'A worker ended with the signal SIGKILL. When the memory is short, the system ends a process: use fewer jobs'],
            [`throw new GpuUnavailableError('The browser of the GPU renderer ended')`, 'The browser of the GPU renderer ended'],
        ] as const) {
            await writeFile(join(folder, 'tries'), '')
            await writeFile(join(folder, 'moving.ts'), movingFilm(`import { appendFileSync } from 'node:fs'
import { GpuUnavailableError } from ${JSON.stringify(resolve('src/stage/gpu-raster.ts'))}
const each = (time) => { if (process.argv[2] === 'film-worker' && time > 4.02 && time < 4.08) { appendFileSync('tries', 'x'); ${how} } }`))
            const failed = cli([...base, '--name', 'failed', '--fps', '20', '--jobs', '2'], folder)
            expect(failed.status).toBe(1)
            expect(failed.stderr).toContain(`The part from 4.00 s to 4.50 s failed: ${said}`)
            // A worker that lost its browser does not take the part again.
            expect((await readFile(join(folder, 'tries'), 'utf8')).length).toBe(3)
        }
        expect((await readdir(join(folder, 'out'))).filter((name) => name.startsWith('.'))).toEqual([])
    }, 240_000)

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
        // An FFmpeg that joins the parts in another order: the count and the settings are right, and the frames are not.
        const turned = part('d.mp4', 20, '-vf', 'negate'), swaps = join(directory, 'ffmpeg-that-swaps')
        await writeFile(swaps, `#!/bin/bash
for arg in "$@"; do case "$arg" in *.ffconcat) { head -1 "$arg"; tail -2 "$arg"; sed -n 2,3p "$arg"; } > "$arg.new" && mv "$arg.new" "$arg";; esac; done
exec ffmpeg "$@"
`, { mode: 0o755 })
        await expect(joinVideoParts({ parts: [first, turned], fps: 10, outputPath: movie, ffmpegPath: swaps })).rejects.toThrow('The joined movie does not hold the frames of its parts.')
        await rm(swaps)
        expect(await readFile(movie, 'utf8')).toBe('the movie of before')
        expect((await joinVideoParts({ parts: [first, same], fps: 10, outputPath: movie })).frameCount).toBe(35)
        expect(pictures(movie).length).toBe(35)
        expect((await readdir(directory)).sort()).toEqual(['a.mp4', 'b.mp4', 'c.mp4', 'd.mp4', 'movie.mp4'])
        // Each of these lengths at 60 fps is a third of a microsecond under the one in the list. The rest of many parts must not add up.
        const uneven = [100, 70, 40, 10].map((frames, index) => {
            const path = join(directory, `u${index}.mp4`)
            expect(spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=60', '-frames:v', String(frames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path]).status).toBe(0)
            return { path, frames }
        })
        const many = Array.from({ length: 280 }, (_, index) => uneven[index % 4]!)
        const joined = await joinVideoParts({ parts: many, fps: 60, outputPath: movie })
        expect(joined.frameCount).toBe(70 * 220)
        // A name that a list of FFmpeg and a shell read in another way.
        const odd = join(directory, `it's "odd" %d #1 {x}\\y`)
        await mkdir(odd)
        await copyFile(first.path, join(odd, 'a.mp4'))
        expect((await joinVideoParts({ parts: [{ path: join(odd, 'a.mp4'), frames: 20 }, same], fps: 10, outputPath: join(odd, 'movie.mp4') })).frameCount).toBe(35)
    }, 60_000)
})
