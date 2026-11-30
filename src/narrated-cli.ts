/**
 * `vizmatic narrated <step> <folder>`: the build of a narrated film, and its single steps.
 *
 * A film folder holds the script, the scenes and `film.json`. The steps for the sound are Python tools
 * under `tools/narration/` of the package, which `uv` runs. The steps for the picture are the `check`
 * and `film` commands of this command line. Each command here is a plan: a list of steps that run in
 * the folder, in order, and stop at the first failure.
 *
 * `build` is the one command of a film: it brings the voice, the score, the mix, the check and the movie up to date,
 * runs only the steps that have work to do, and says why it ran or skipped each one. `batch` builds each film of a
 * folder of films, and `gallery` writes a page to review them.
 *
 * The files of the film are checked in one place, the `verify` tool, before any step runs.
 */
import { spawn, spawnSync, type ChildProcess } from 'child_process'
import { createHash } from 'crypto'
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { readFile } from 'fs/promises'
import { basename, join, relative, resolve } from 'path'
import { fileURLToPath } from 'url'
import { filmHashes, lastWrite, movieState, POSTER_SOURCE, removeBuildRecord, writeBuildRecord, type CheckFinding, type FilmMovie, type MovieState } from './narrated-record'
import type { FilmCost } from './film-cost'
import type { Quality } from './stage/export'
import { LOOKS, type LookName } from './stage/look'
import { narration, type NarrationTiming } from './stage/narration'
import { Stage } from './stage/stage'

/** What `film.json` gives the command line, with a default for each key. The `verify` tool checks and fills it. */
export interface NarratedParticulars {
    /** The film file, in the folder. Defaults to film.ts. */
    entry: string
    /** The name of the movie in dist/, without its extension. Defaults to the name of the film file. */
    output: string
    /** Defaults to midnight. */
    look: LookName
    /** More options for the check, such as ["--text-margin", "30"]. */
    check: string[]
    /**
     * Render threads: for a build, and for a draft. Defaults to 6 and 3. With jobs, the render makes the movie in parts, in that many processes. `solids` says who draws the solids, in each step.
     * `mostCost` is the most seconds that a frame may take: a build of the delivered movie stops before its render when a moment is over it.
     */
    render: { workers: number; draftWorkers: number; jobs?: number | 'auto'; solids?: 'cpu' | 'gpu'; mostCost?: number }
    /** Commands that run in the folder before the voice, such as one that computes the data of the film. */
    before: string[][]
    /** For a build: is timing.json the voice of this script, with its takes on the disk, and why. */
    voice: { current: boolean; why: string }
    /**
     * For a build of a film with a score.json: is the WAV of the music the score of this timing and of this plan, and why.
     * `moves` is true when the step also puts the timing on the beat. A film with no score.json has no score to compose.
     */
    score?: { current: boolean; why: string; moves: boolean }
    /** True when an effect of film.json is on a mark of the picture, so the mix needs the marks of the film. */
    marks?: boolean
    /** True when score.json names a mark of the picture, so the score needs the marks of the film. */
    scoreMarks?: boolean
    /** The true peak that the sound of the movie is held at after its codec, when film.json gives one. */
    peak?: number
    /** For a build: is narration.wav the mix of this timing and of the mix of film.json, and why. */
    mix: { current: boolean; why: string }
    /** Where each scene is in the film, in seconds, when the timing is current: its first word, and the end of its last hold. */
    scenes: { id: string; start: number; end: number }[]
    /** The silence between two scenes, and the length of the film, in seconds. */
    gap: number
    length: number
}

interface StepSpec {
    /** One line for the list of the steps. */
    note: string
    /** The options of the step. A value names what an option takes, and an empty value is a flag. */
    options: Readonly<Record<string, string>>
    /** What the words after the folder are, for a step that takes some. */
    words?: string
}

const DRY_RUN = { '--dry-run': '' }
const MOVIE = { '--draft': '', ...DRY_RUN }

export const NARRATED_STEPS = {
    build: { note: 'Bring the film up to date, from the script to the movie: the voice of each beat that changed, the score of score.json, the mix, the beat list, the check, and the render. It says why it runs or skips each step. With --draft, the movie is <name>-draft.mp4. With --changed, it does nothing when nothing of the film changed since its last build.', options: { '--draft': '', '--scene': 'id,...', '--quality': 'draft|standard|high|master', '--dither': '', '--no-dither': '', '--workers': 'n', '--jobs': 'n|auto', '--solids': 'cpu|gpu', '--allow-findings': '', '--changed': '', ...DRY_RUN } },
    voice: { note: 'Speak script.json on this machine. Writes audio/ and timing.json.', options: DRY_RUN },
    draft: { note: 'Write a timing with estimated times and no sound, for a first look at the scenes.', options: DRY_RUN },
    score: { note: 'Compose the score of score.json, locked to the words of timing.json. Puts its moments on the beat, and writes audio/score.wav, or the WAV that mix.music of film.json names.', options: DRY_RUN },
    marks: { note: 'Write the moments that the scenes mark for the sound, with c.mark, to audio/marks.json. The mix puts an effect with a "mark" there.', options: DRY_RUN },
    mix: { note: 'Mix the voice, the background pad or the score of the film, and selected sound effects into narration.wav. It says how loud the film is and how far the music is under the voice in each scene.', options: { '--json': '', ...DRY_RUN } },
    loudness: { note: 'Measure narration.wav as a broadcast meter does, and mix nothing: the loudness, the true peak, and the music under the voice in each scene. With --movie, the sound of the rendered movie after its codec.', options: { '--movie': '', '--draft': '', '--json': '', ...DRY_RUN }, words: 'movie.mp4' },
    check: {
        note: 'Check the layout of the film, at rest and with --motion in every frame.',
        options: {
            '--motion': '', '--json': '', '--content-top': 'px', '--text-margin': 'px', '--text-gap': 'part',
            '--text-size': 'px', '--empty-space': 'part', '--empty-seconds': 's', '--reading-speed': 'n', '--flashes': '', '--flash-seconds': 's', '--picture-report': '', '--still-seconds': 's', '--stepped': '', '--solids': 'cpu|gpu', ...DRY_RUN,
        },
    },
    cost: {
        note: 'How long one frame takes, what takes the time, and how long the render takes. Draws moments of the film, and writes no movie.',
        options: { '--scene': 'id,...', '--frame': 't,...', '--range': 'a:b', '--every': 'seconds', '--quality': 'draft|standard|high|master', '--width': 'n', '--most-cost': 'seconds', '--solids': 'cpu|gpu', '--json': '', ...DRY_RUN },
    },
    stills: { note: 'One full-size still for each beat, or for the times of --frame.', options: { '--scene': 'id,...', '--frame': 't,...', '--name': 'name', '--width': 'n', '--solids': 'cpu|gpu', ...DRY_RUN } },
    sheet: { note: 'Contact sheets of the film.', options: { '--scene': 'id,...', '--name': 'name', '--every': 'seconds|shot', '--range': 'a:b', '--frame': 't,...', '--columns': 'n', '--width': 'n', '--solids': 'cpu|gpu', ...DRY_RUN } },
    poster: { note: 'Write poster.png, the still of a thumbnail: from scenes/poster.ts, or from the moment that the film names.', options: { '--frame': 't', '--width': 'n', ...DRY_RUN } },
    beats: { note: 'Print where each beat starts and ends. With --words, the spoken words of a scene, to choose a cue.', options: { '--words': '', ...DRY_RUN }, words: 'scene ...' },
    transcribe: { note: 'Transcribe each take, and show the words that differ from the script.', options: DRY_RUN, words: 'scene or scene/beat ...' },
    sync: { note: 'Transcribe the rendered movie, and compare the voice with the timeline.', options: MOVIE, words: 'movie.mp4' },
    lag: { note: 'The lag of each take in the movie that sync read, to a sample.', options: DRY_RUN },
    probe: { note: 'The streams, the chapters, the captions and the hash of the rendered movie.', options: MOVIE, words: 'movie.mp4' },
    resound: { note: 'Put a new narration.wav into the rendered movie, without a new render of the picture.', options: MOVIE, words: 'movie.mp4' },
} as const satisfies Record<string, StepSpec>

export type NarratedCommand = keyof typeof NARRATED_STEPS

export interface NarratedRequest {
    command: NarratedCommand
    /** The folder of the film, as an absolute path. */
    folder: string
    /** The folder as the person named it, for the commands that a step suggests. */
    shown: string
    /** The options of the step that were given. A flag has the value true. */
    options: ReadonlyMap<string, string | true>
    /** The words after the folder: scenes, beats, or a movie. */
    words: readonly string[]
}

export type NarratedStep = (
    /** A command that runs in the folder. `words` is the short form that a person reads. */
    | { kind: 'run'; label: string; command: string; args: string[]; words: string[]; env?: Record<string, string> }
    /** The layout check of a build. A finding stops the build, unless the author allows findings. */
    | { kind: 'check'; label: string; command: string; args: string[]; words: string[]; allowFindings: boolean }
    /** The budget of a build. A frame that is too slow stops the build, unless the author allows findings. */
    | { kind: 'cost'; label: string; command: string; args: string[]; words: string[]; allowFindings: boolean }
) & {
    /** What the step prints goes to the error stream, because the output of the command is the data of another step. */
    aside?: boolean
    /** For a step of a build: why it runs. */
    why?: string
    /** For a step of a build: why it does not run. A step with this is not run. */
    skip?: string
}

const QUALITIES: readonly Quality[] = ['draft', 'standard', 'high', 'master']
// A name that goes into a path under the folder of the film: no folder, and no way up.
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/
const SCENE_ID = /^[A-Za-z0-9][A-Za-z0-9-]*$/
// The Python tools sit beside dist/ in the package, and beside src/ in the repository.
const TOOLS = fileURLToPath(new URL('../tools/narration/', import.meta.url))

/** Export a cue for a film that has its own audio mixer. */
export function runSoundsCommand(args: string[]): void {
    const result = spawnSync('uv', [
        'run', '--no-project', '--script', join(TOOLS, 'soundbed.py'),
        ...(args.length ? args : ['list']),
    ], { stdio: 'inherit', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } })
    if (result.error) throw new Error(`Could not start uv for the sound library: ${result.error.message}`)
    process.exitCode = result.status ?? 1
}

const BATCH_NOTE = 'Build each film under a folder, some at a time, each step only when it has work. It goes on after a failure, prints a table, and writes a report.'
const BATCH_USAGE = '--films <n|auto>, --only <id ...>, --changed, --draft, --check-only, --quality <draft|standard|high|master>, --jobs <n|auto>, --allow-findings, --report <file>, --json'
const GALLERY_NOTE = 'Write one page to review the films under a folder: a player, the chapters, the captions and the check of each film, with a place for a verdict and a note.'
const GALLERY_USAGE = '--out <folder>, --draft, --copy, --title <text>'

function optionList(command: NarratedCommand): string {
    return Object.entries(NARRATED_STEPS[command].options).map(([name, takes]) => (takes ? `${name} <${takes}>` : name)).join(', ')
}

function usageText(): string {
    const steps = Object.entries(NARRATED_STEPS).map(([name, step]) => `  ${name.padEnd(12)}${step.note}\n${' '.repeat(14)}${optionList(name as NarratedCommand)}`).join('\n')
    return `vizmatic narrated <step> <folder> [options]\n\nSteps, each with its options:\n${steps}\n\nFor a folder of films:\n  batch       ${BATCH_NOTE}\n${' '.repeat(14)}${BATCH_USAGE}\n  gallery     ${GALLERY_NOTE}\n${' '.repeat(14)}${GALLERY_USAGE}\n\n--dry-run checks the files of the film, prints the steps, and runs none.`
}

/** Read a command line. An option that the step does not have is an error, so a mistyped option never runs the step with its defaults. */
export function parseNarratedArgs(argv: readonly string[]): NarratedRequest {
    const [command, folder] = argv
    if (!command || !Object.hasOwn(NARRATED_STEPS, command)) throw new Error(`${command ? `Unknown step ${JSON.stringify(command)} for vizmatic narrated.\n\n` : ''}${usageText()}`)
    if (!folder || folder.startsWith('--')) throw new Error(`vizmatic narrated ${command} needs the folder of the film, such as: vizmatic narrated ${command} .`)
    const step: StepSpec = NARRATED_STEPS[command as NarratedCommand]
    const options = new Map<string, string | true>(), words: string[] = []
    for (let i = 2; i < argv.length; i++) {
        const arg = argv[i]!
        if (!arg.startsWith('--')) {
            if (!step.words) throw new Error(`vizmatic narrated ${command} takes the folder and no other word, but received ${JSON.stringify(arg)}. Its options are: ${optionList(command as NarratedCommand)}`)
            words.push(arg)
        } else if (!Object.hasOwn(step.options, arg)) {
            throw new Error(`Unknown option ${arg} for vizmatic narrated ${command}. Its options are: ${optionList(command as NarratedCommand)}`)
        } else if (step.options[arg]) {
            const value = argv[++i]
            if (value === undefined || value.startsWith('--')) throw new Error(`${arg} needs a value: ${arg} <${step.options[arg]}>`)
            options.set(arg, value)
        } else {
            options.set(arg, true)
        }
    }
    const request: NarratedRequest = { command: command as NarratedCommand, folder: resolve(folder), shown: folder, options, words }
    checkValues(request)
    return request
}

function value(request: NarratedRequest, name: string): string | undefined {
    const found = request.options.get(name)
    return typeof found === 'string' ? found : undefined
}

function scenesOf(request: NarratedRequest): string[] {
    return (value(request, '--scene') ?? '').split(',').map((id) => id.trim()).filter(Boolean)
}

/** Stop on a value that is not of its kind, before any step runs. A name and a scene go into paths under the folder. */
function checkValues(request: NarratedRequest): void {
    const quality = value(request, '--quality')
    if (quality !== undefined && !QUALITIES.includes(quality as Quality)) throw new Error(`--quality must be one of ${QUALITIES.join(', ')}, but received ${quality}`)
    for (const name of ['--workers', '--width', '--columns']) {
        const given = value(request, name)
        if (given !== undefined && !(Number.isInteger(Number(given)) && Number(given) > 0)) throw new Error(`${name} must be a whole number over 0, but received ${given}`)
    }
    const mostCost = value(request, '--most-cost')
    if (mostCost !== undefined && !(Number(mostCost) > 0)) throw new Error(`--most-cost is the most seconds that a frame may take, such as 1.2, but received ${mostCost}`)
    const jobs = value(request, '--jobs')
    if (jobs !== undefined && jobs !== 'auto' && !/^[1-9]\d*$/.test(jobs)) throw new Error(`--jobs is auto, or a whole number over 0, but received ${jobs}`)
    const solids = value(request, '--solids')
    if (solids !== undefined && solids !== 'cpu' && solids !== 'gpu') throw new Error(`--solids must be cpu or gpu, but received ${solids}`)
    const name = value(request, '--name')
    if (name !== undefined && !FILE_NAME.test(name)) throw new Error(`--name is the name of a folder under stills/, with letters, digits, dots, hyphens and underscores, but received ${JSON.stringify(name)}`)
    for (const id of scenesOf(request)) {
        if (!SCENE_ID.test(id)) throw new Error(`--scene takes the ids of scenes, which have letters, digits and hyphens, but received ${JSON.stringify(id)}`)
    }
}

/**
 * One time for each beat, for a full-size still of each: just before its voice ends, when its picture is
 * complete. The last beat of a scene is taken earlier, before the scene starts to clear.
 */
export function stillTimes(timing: NarrationTiming, scenes: readonly string[] = []): number[] {
    const voice = narration(new Stage({}), timing, { captions: false, chapters: false })
    for (const id of scenes) voice.scene(id)
    return voice.scenes.filter((scene) => scenes.length === 0 || scenes.includes(scene.id)).flatMap((scene) => scene.beats.map((beat, index) => {
        const last = index === scene.beats.length - 1
        const target = Math.max(beat.start, beat.end - (last ? 0.45 : 0.05))
        return Math.round(target * 100) / 100
    }))
}

/** Where the scenes of a timing are in the film. A timing with estimated times has them too. */
function timedScenes(timing: NarrationTiming & { tail?: number }): Pick<NarratedParticulars, 'scenes' | 'gap' | 'length'> {
    const voice = narration(new Stage({}), timing, { captions: false, chapters: false })
    return { scenes: voice.scenes.map(({ id, start, end }) => ({ id, start, end })), gap: voice.gap, length: voice.duration + voice.gap + (timing.tail ?? 0) }
}

/** The options of a request as words, for the tool or the command that takes them as they are. */
function optionWords(request: NarratedRequest, names?: readonly string[]): string[] {
    return [...request.options].filter(([name]) => name !== '--dry-run' && (!names || names.includes(name))).flatMap(([name, given]) => (given === true ? [name] : [name, given]))
}

/** A step that runs one of the Python tools on the folder. */
function tool(name: string, folder: string, args: readonly string[] = []): NarratedStep {
    return { kind: 'run', label: name, command: 'uv', args: ['run', join(TOOLS, `${name}.py`), folder, ...args], words: ['uv', 'run', `tools/narration/${name}.py`, '.', ...args] }
}

/** A step that runs this command line again in the folder: the check, the render, the stills. */
function vizmatic(self: readonly string[], label: string, args: readonly string[], env?: Record<string, string>): NarratedStep {
    const [node, ...script] = self
    return { kind: 'run', label, command: node!, args: [...script, ...args], words: ['vizmatic', ...args], ...(env ? { env } : {}) }
}

/** A step that writes the moments that the scenes mark for the sound. It compiles the film, and renders nothing. */
function marksStep(film: NarratedParticulars, self: readonly string[]): NarratedStep {
    return vizmatic(self, 'marks', ['film', film.entry, '--marks', 'audio/marks.json', '--look', film.look])
}

/** The first half of the score step: it puts the moments of the plan on the beat, and composes nothing. */
function beatStep(folder: string): NarratedStep {
    return { ...tool('score', folder, ['--beat']), label: 'beat' }
}

/** Who draws the solids: what the command asks for, or what film.json says. */
function solidsArgs(request: NarratedRequest, film: NarratedParticulars): string[] {
    const solids = value(request, '--solids') ?? film.render.solids
    return solids ? ['--solids', solids] : []
}

/** What measures the frames of the film. */
function costArgs(request: NarratedRequest, film: NarratedParticulars, more: readonly string[]): string[] {
    const most = value(request, '--most-cost') ?? film.render.mostCost
    return ['film', film.entry, '--cost', '--look', film.look, ...(most === undefined ? [] : ['--most-cost', String(most)]), ...solidsArgs(request, film), ...more]
}

/** The step of a build that measures the frames before the render, with what the render has. */
function costStep(request: NarratedRequest, film: NarratedParticulars, self: readonly string[], more: readonly string[], draft: boolean): NarratedStep {
    const { label, command, args, words } = vizmatic(self, 'cost', costArgs(request, film, more))
    return {
        kind: 'cost', label, command, args, words, allowFindings: request.options.has('--allow-findings'),
        ...(draft ? { skip: `a draft draws fewer samples. To measure the delivered movie: vizmatic narrated cost ${request.shown}` } : { why: `film.json says that a frame takes ${film.render.mostCost} s at the most` }),
    }
}

function checkArgs(request: NarratedRequest, film: NarratedParticulars, more: readonly string[] = []): string[] {
    return ['check', film.entry, '--look', film.look, ...film.check, ...solidsArgs(request, film), ...more]
}

/** What a build makes: the delivered movie, a draft of the whole film, or a draft of some scenes. */
interface BuildTarget {
    draft: boolean
    quality: Quality
    /** The scenes of a draft of a part of the film, in the order of the film. Empty for the whole film. */
    scenes: string[]
    /** The name of the movie in dist/, without its extension. */
    name: string
}

/**
 * The name of the movie that a build writes. A draft has "draft" in the name of every file that it writes,
 * so it never replaces a file of the delivered film.
 */
export function movieName(film: Pick<NarratedParticulars, 'output'>, draft: boolean, scenes: readonly string[] = []): string {
    return `${film.output}${draft ? '-draft' : ''}${scenes.map((id) => `-${id}`).join('')}`
}

function buildTarget(request: NarratedRequest, film: NarratedParticulars): BuildTarget {
    const asked = value(request, '--quality') as Quality | undefined
    const draft = request.options.has('--draft') || asked === 'draft'
    const wanted = scenesOf(request)
    if (wanted.length > 0 && !draft) throw new Error('--scene makes a movie of some scenes, and that is a draft: add --draft. The delivered movie always holds every scene.')
    // The scenes are known when the timing is current. Before the first voice, the render step checks them.
    const known = film.scenes.map((scene) => scene.id)
    const unknown = known.length > 0 ? wanted.filter((id) => !known.includes(id)) : []
    if (unknown.length > 0) throw new Error(`--scene names the scene ${unknown.map((id) => JSON.stringify(id)).join(', ')}, and the film has no scene with that id. Its scenes are: ${known.join(', ')}`)
    const scenes = known.length > 0 ? known.filter((id) => wanted.includes(id)) : wanted
    return { draft, quality: asked ?? (draft ? 'draft' : 'standard'), scenes, name: movieName(film, draft, scenes) }
}

/** The part of the film that a draft of some scenes shows: from just before its first scene opens to the start of the scene after its last one. */
function sceneRange(film: Pick<NarratedParticulars, 'scenes' | 'gap' | 'length'>, scenes: readonly string[]): [number, number] | undefined {
    const chosen = film.scenes.filter((scene) => scenes.includes(scene.id))
    if (chosen.length === 0) return undefined
    const round = (seconds: number) => Math.round(seconds * 100) / 100
    const last = chosen[chosen.length - 1]!
    // The picture of the last scene of the film stays to the end of the film.
    const end = last.id === film.scenes[film.scenes.length - 1]!.id ? film.length : last.end + film.gap
    return [round(Math.max(0, chosen[0]!.start - film.gap - 0.3)), round(end)]
}

/** What the score step of a build did, or does: it composed the score, and it moved the takes of the voice. */
interface ScoreWork {
    ran: boolean
    moved: boolean
}

/**
 * The steps of a build, in order: the commands of the film, the voice, the score of a film that has a plan
 * for one, the mix, the beat list, the check with motion, the render, and the record of the timing of the
 * picture. A step with `skip` has no work to do, and says why. `voiceRan` is true when the voice step ran, or
 * runs: the score, the mix and the beat list follow it. `score` is the work of the score step, when it is known.
 */
export function buildSteps(request: NarratedRequest, film: NarratedParticulars, self: readonly string[], voiceRan = !film.voice.current, score?: ScoreWork): NarratedStep[] {
    const target = buildTarget(request, film)
    const workers = value(request, '--workers') ?? String(target.draft ? film.render.draftWorkers : film.render.workers)
    const jobs = value(request, '--jobs') ?? String(film.render.jobs ?? 1)
    const [node, ...script] = self
    const partial = target.scenes.length > 0
    const check = checkArgs(request, film, ['--motion'])
    const range = partial ? sceneRange(film, target.scenes) : undefined
    const movie = join('dist', `${target.name}.mp4`)
    // The render takes the dither options as they are, in the order given: its last one decides.
    const dither = [...request.options.keys()].filter((name) => name === '--dither' || name === '--no-dither')
    const render = vizmatic(self, 'render', [
        'film', film.entry, '--name', target.name, '--quality', target.quality, '--out', 'dist', '--look', film.look, '--format', 'mp4', '--workers', workers, ...(jobs === '1' ? [] : ['--jobs', jobs]), '--audio', 'narration.wav', ...(film.peak === undefined ? [] : ['--audio-peak', String(film.peak)]), ...solidsArgs(request, film),
        ...(range ? ['--range', `${range[0]}:${range[1]}`] : []),
        ...dither,
    ], partial ? { VIZMATIC_SCENES: target.scenes.join(',') } : undefined)
    const again = `vizmatic narrated beats ${request.shown}`
    const composed = score ?? { ran: film.score?.current === false, moved: film.score?.moves ?? false }
    return [
        ...film.before.map(([command, ...args]): NarratedStep => ({ kind: 'run', label: 'before', command: command!, args, words: [command!, ...args], why: 'film.json lists it under "before"' })),
        { ...tool('voice', request.folder), ...(film.voice.current ? { skip: film.voice.why } : { why: film.voice.why }) },
        // The marks of the picture follow the timing, and the score follows the marks. So the beat comes first.
        ...(film.score && film.scoreMarks ? [
            { ...beatStep(request.folder), ...(film.score.moves ? { why: 'score.json puts its moments on the beat, and the marks of the picture follow the timing' } : { skip: 'timing.json has the beat of score.json' }) },
            { ...marksStep(film, self), why: 'score.json names a mark of the picture' },
        ] : []),
        ...(film.score ? [{ ...tool('score', request.folder), ...(composed.ran ? { why: voiceRan ? 'the voice was made again' : film.score.why } : { skip: film.score.why }) }] : []),
        // The picture can change with any file of the film, so its marks are read each time. The mix is made again when they moved.
        ...(film.marks && !(film.score && film.scoreMarks) ? [{ ...marksStep(film, self), why: 'film.json has an effect on a mark of the picture' }] : []),
        { ...tool('mix', request.folder), ...(voiceRan ? { why: 'the voice was made again' } : composed.ran ? { why: 'the score was composed again' } : film.mix.current ? { skip: film.mix.why } : { why: film.mix.why }) },
        { ...tool('beats', request.folder), ...(voiceRan || composed.moved ? { why: 'the times of the beats are new' } : { skip: `the timing did not change. To print the beats: ${again}` }) },
        partial
            ? { kind: 'check', label: 'check', command: node!, args: [...script, ...check], words: ['vizmatic', ...check], allowFindings: true, skip: `a check of some scenes would report the other scenes as empty frames. To check the film: vizmatic narrated check ${request.shown} --motion` }
            : { kind: 'check', label: 'check', command: node!, args: [...script, ...check], words: ['vizmatic', ...check], allowFindings: request.options.has('--allow-findings'), why: 'the picture can change with any file of the film' },
        ...(film.render.mostCost === undefined ? [] : [costStep(request, film, self, ['--quality', target.quality, '--workers', workers, ...dither], target.draft)]),
        // The render writes the movie under its own name. No step writes to the path of another movie.
        { ...render, why: partial ? `a draft of ${target.scenes.join(', ')} alone` : target.draft ? 'a draft of the whole film' : 'the delivered movie' },
        { ...tool('record', request.folder, [movie]), ...(partial ? { skip: 'a movie of some scenes has no timing of its own' } : { why: 'the movie keeps the timing of its picture, for the resound and sync steps' }) },
    ]
}

/** What the command line adds to film.json for a movie. The threads and the processes leave the movie as it is. */
export function movieOptions(request: NarratedRequest, draft: boolean, quality?: string): string {
    const picture = ['--dither', '--no-dither', '--solids'].filter((name) => request.options.has(name)).map((name) => [name, request.options.get(name)].filter((word) => word !== true).join(' '))
    return [draft ? 'draft' : 'delivered', `quality ${quality ?? (draft ? 'draft' : 'standard')}`, ...picture].join(', ')
}

/** The folder under stills/ for the stills of a command. Without a name, it says what they are. */
function stillsFolder(request: NarratedRequest): string {
    const name = value(request, '--name'), scenes = scenesOf(request)
    if (name) return join('stills', name)
    if (scenes.length > 0) return join('stills', scenes.join('-'))
    if (request.command === 'sheet') return join('stills', 'sheet')
    return join('stills', request.options.has('--frame') ? 'frames' : 'beats')
}

/** Stills or contact sheets of the film. With scenes, `narrated()` builds only those, at their times in the whole film. */
function picturesStep(request: NarratedRequest, film: NarratedParticulars, self: readonly string[], which: readonly string[]): NarratedStep {
    const scenes = scenesOf(request)
    return vizmatic(self, request.command, ['film', film.entry, ...which, '--out', stillsFolder(request), '--look', film.look, ...solidsArgs(request, film)], scenes.length > 0 ? { VIZMATIC_SCENES: scenes.join(',') } : undefined)
}

/** The steps of one command, in order. `self` is how to run this command line again, for the check and the render. */
export function planNarrated(request: NarratedRequest, film: NarratedParticulars, self: readonly string[], timing?: NarrationTiming): NarratedStep[] {
    switch (request.command) {
        case 'build':
            return buildSteps(request, film, self)
        case 'resound':
            // A draft and the delivered movie are named by the option. A path of a movie is made absolute from where the person is.
            return [tool('resound', request.folder, [...request.words.map((word) => resolve(word)), ...optionWords(request)])]
        case 'marks':
            return [marksStep(film, self)]
        case 'score':
            // A plan that names a mark of the picture needs the marks of the timing that it makes.
            return [...(film.scoreMarks ? [beatStep(request.folder), marksStep(film, self)] : []), tool('score', request.folder, optionWords(request))]
        case 'mix':
            // An effect on a mark needs the marks of the picture as it is now.
            // With --json, the output is the report and nothing else, so what the marks step prints goes to the error stream.
            return [...(film.marks ? [{ ...marksStep(film, self), ...(request.options.has('--json') ? { aside: true } : {}) }] : []), tool('mix', request.folder, optionWords(request))]
        case 'check':
            return [vizmatic(self, 'check', checkArgs(request, film, optionWords(request, [...request.options.keys()].filter((name) => name !== '--solids'))))]
        case 'cost': {
            const scenes = scenesOf(request), range = scenes.length > 0 ? sceneRange(timing ? timedScenes(timing) : film, scenes) : undefined
            return [vizmatic(self, 'cost', costArgs(request, film, [
                ...(range && !request.options.has('--range') && !request.options.has('--frame') ? ['--range', `${range[0]}:${range[1]}`] : []), ...optionWords(request, ['--frame', '--range', '--every', '--quality', '--width', '--json']),
            ]), scenes.length > 0 ? { VIZMATIC_SCENES: scenes.join(',') } : undefined)]
        }
        case 'stills': {
            const times = value(request, '--frame') ?? stillTimes(timing ?? { scenes: [] }, scenesOf(request)).join(',')
            if (times === '') throw new Error('vizmatic narrated stills found no beat. Give the times with --frame.')
            return [picturesStep(request, film, self, ['--frame', times, '--width', value(request, '--width') ?? '1920'])]
        }
        case 'sheet':
            return [picturesStep(request, film, self, ['--sheet', ...optionWords(request, ['--every', '--range', '--frame', '--columns', '--width'])])]
        case 'sync':
        case 'probe':
        case 'loudness':
            // The tool runs in the folder of the film, so the path of a movie is made absolute from where the person is.
            return [tool(request.command, request.folder, [...request.words.map((word) => resolve(word)), ...optionWords(request)])]
        default:
            return [tool(request.command, request.folder, [...request.words, ...optionWords(request)])]
    }
}

/** What a build writes, and which movie it leaves alone. `verb` is "wrote" after a build, and "writes" for a dry run. */
export function buildReport(film: NarratedParticulars, draft: boolean, deliveredExists: boolean, verb: 'wrote' | 'writes' = 'wrote', scenes: readonly string[] = []): string {
    const written = join('dist', `${movieName(film, draft, scenes)}.mp4`), delivered = join('dist', `${film.output}.mp4`)
    if (!draft) return `build: ${verb} ${written}, the delivered movie.`
    const left = deliveredExists ? `The delivered movie ${delivered} is left as it is.` : `There is no delivered movie yet: a build without --draft writes ${delivered}.`
    const what = scenes.length > 0 ? `a draft of the scene ${scenes.map((id) => JSON.stringify(id)).join(', ')} alone` : 'a draft'
    return `build: ${verb} ${written}, ${what}. ${left}`
}

/** One line for a step of a build: that it runs and why, or that it is skipped and why. */
export function stepLine(step: NarratedStep): string {
    return step.skip !== undefined ? `build: ${step.label} is skipped: ${step.skip}` : `build: ${step.label} runs: ${step.why ?? 'it is a step of the build'}`
}

function shown(step: NarratedStep): string {
    const env = step.kind === 'run' ? Object.entries(step.env ?? {}).map(([name, given]) => `${name}=${given} `).join('') : ''
    return `${env}${step.words.join(' ')}`
}

/** What every step gets: the folder as the person named it, the looks, and no cache of Python beside the tools. */
function stepEnvironment(request: NarratedRequest, own: Record<string, string> = {}): NodeJS.ProcessEnv {
    return {
        ...process.env,
        // Python must not write its cache beside the tools, which are inside the installed package.
        PYTHONDONTWRITEBYTECODE: '1',
        VIZMATIC_FOLDER: request.shown,
        VIZMATIC_LOOKS: Object.keys(LOOKS).join(','),
        // A list of scenes that was left in the environment must not make a partial movie. A step that wants scenes sets them.
        VIZMATIC_SCENES: '',
        ...own,
    }
}

/** Where the lines of the steps go, and what stops them. A build in a terminal and one of a batch differ in this only. */
export interface StepRunner {
    line(text: string): void
    /** A file for what the steps print. Without it, they print to the terminal. */
    log?: number
    signal?: AbortSignal
    /** Wait for a turn before a step that only one build at a time may run, and give the turn back. */
    turn?(label: string): Promise<() => void>
}

const terminal = (signal?: AbortSignal): StepRunner => ({ line: (text) => console.error(text), signal })

interface StepResult {
    status: number | null
    error?: Error
    stdout: string
}

/** Run one command in the folder of the film. Output that is `kept` is data for this program, and one that is `aside` goes to the error stream. */
function runCommand(command: string, args: readonly string[], request: NarratedRequest, runner: StepRunner, env: NodeJS.ProcessEnv, output: 'shown' | 'aside' | 'kept' = 'shown'): Promise<StepResult> {
    return new Promise((done) => {
        const shown = runner.log ?? 'inherit'
        let child: ChildProcess
        try {
            child = spawn(command, args, { cwd: request.folder, env, stdio: [runner.log === undefined ? 'inherit' : 'ignore', output === 'kept' ? 'pipe' : output === 'aside' ? runner.log ?? 2 : shown, shown] })
        } catch (error) {
            done({ status: null, error: error as Error, stdout: '' })
            return
        }
        const chunks: Buffer[] = []
        child.stdout?.on('data', (chunk: Buffer) => chunks.push(chunk))
        const stop = () => { child.kill('SIGTERM') }
        runner.signal?.addEventListener('abort', stop, { once: true })
        if (runner.signal?.aborted) stop()
        let error: Error | undefined
        child.once('error', (problem) => { error = problem; end(null) })
        child.once('close', (status) => end(status))
        let ended = false
        const end = (status: number | null) => {
            if (ended) return
            ended = true
            runner.signal?.removeEventListener('abort', stop)
            done({ status, ...(error ? { error } : {}), stdout: Buffer.concat(chunks).toString('utf8') })
        }
    })
}

function failure(step: NarratedStep, result: StepResult): Error | undefined {
    if (result.error) {
        const missing = (result.error as NodeJS.ErrnoException).code === 'ENOENT'
        const hint = step.command === 'uv' ? ' The sound tools and the check of the files run with uv: https://docs.astral.sh/uv/' : ''
        return new Error(missing ? `${step.command} is not installed, and the step "${step.label}" needs it.${hint}` : `the step "${step.label}" did not start: ${result.error.message}`)
    }
    if (result.status !== 0) return new Error(`the step "${step.label}" failed${result.status === null ? '' : ` with exit code ${result.status}`}`)
    return undefined
}

function stopped(): Error {
    const error = new Error('The build was stopped.')
    error.name = 'AbortError'
    return error
}

export interface CheckReport {
    files: { source: string; diagnostics: CheckFinding[] }[]
}

/** The findings of a check, one line each, for the error stream. */
export function findingLines(report: CheckReport): string[] {
    return report.files.flatMap((file) => file.diagnostics.map((found) => {
        const when = found.time === undefined ? '' : found.until !== undefined && found.until !== found.time ? ` at ${found.time.toFixed(2)}s to ${found.until.toFixed(2)}s` : ` at ${found.time.toFixed(2)}s`
        return `  ${found.severity} ${found.code}${when}: ${found.message}`
    }))
}

/**
 * What the check of a build says, and if the build stops. A build with a finding stops before the render,
 * because a render takes minutes and a finding is cheaper to fix first. The author can allow findings.
 */
export function checkOutcome(report: CheckReport, allowFindings: boolean): { lines: string[]; stop?: string } {
    const lines = findingLines(report)
    if (lines.length === 0) return { lines: ['check: no finding'] }
    if (allowFindings) return { lines: [...lines, `check: ${lines.length} finding(s), allowed by --allow-findings`] }
    return { lines, stop: `the check has ${lines.length} finding(s), so the build stops before the render. Fix them, or build with them: add --allow-findings` }
}

/** The report that a command printed as JSON. The film can print before it. */
function reportIn<T>(stdout: string, right: (parsed: T) => boolean): T | undefined {
    for (let start = stdout.indexOf('{'); start >= 0; start = stdout.indexOf('{', start + 1)) {
        try {
            const parsed = JSON.parse(stdout.slice(start)) as T
            if (parsed && right(parsed)) return parsed
        } catch {
            // Skip earlier braces printed by user code before the JSON report.
        }
    }
    return undefined
}

/**
 * What the budget of a build says, and if the build stops. A moment that other programs or a machine with no GPU can have
 * made slow is a warning: a build must not stop for what the film is not.
 */
export function budgetOutcome(cost: Pick<FilmCost, 'over' | 'unsure' | 'mostCost'>, allowFindings: boolean): { lines: string[]; stop?: string } {
    const sure = cost.over - cost.unsure, lines = cost.unsure > 0 ? [`cost: warning: ${cost.unsure} moment${cost.unsure === 1 ? '' : 's'} over ${cost.mostCost} s ${cost.unsure === 1 ? 'does' : 'do'} not count, because other programs or a machine with no GPU can be the reason`] : []
    if (sure === 0) return { lines: [...lines, `cost: no ${cost.unsure > 0 ? 'other ' : ''}moment takes more than ${cost.mostCost} s`] }
    const said = `${sure} moment${sure === 1 ? ' takes' : 's take'} more than ${cost.mostCost} s`
    if (allowFindings) return { lines: [...lines, `cost: ${said}, allowed by --allow-findings`] }
    return { lines, stop: `${said}, so the build stops before the render. Make them faster, raise render.mostCost in film.json, or build with them: add --allow-findings` }
}

/** Measure the frames of a build. The table goes to the log, and the reason to stop the build is in what it returns. */
async function runCost(step: Extract<NarratedStep, { kind: 'cost' }>, request: NarratedRequest, runner: StepRunner): Promise<string | undefined> {
    const release = await runner.turn?.(step.label)
    try {
        const result = await runCommand(step.command, [...step.args, '--json'], request, runner, stepEnvironment(request), 'kept')
        if (runner.signal?.aborted) throw stopped()
        const report = reportIn<{ films: (FilmCost & { source: string })[] }>(result.stdout, ({ films }) => Array.isArray(films)), cost = report?.films[0]
        if (!cost) throw failure(step, result) ?? new Error('the cost printed no report')
        const { costLines } = await import('./film-cost'), outcome = budgetOutcome(cost, step.allowFindings)
        for (const line of [...costLines(cost.source, cost), ...outcome.lines]) runner.line(line)
        return outcome.stop
    } finally {
        release?.()
    }
}

/** Run the layout check of a build. The findings are in what it returns, and so is the reason to stop the build. */
async function runCheck(step: Extract<NarratedStep, { kind: 'check' }>, request: NarratedRequest, runner: StepRunner): Promise<{ findings: CheckFinding[]; stop?: string }> {
    const result = await runCommand(step.command, [...step.args, '--json'], request, runner, stepEnvironment(request), 'kept')
    const { stdout } = result, report = reportIn<CheckReport>(stdout, ({ files }) => Array.isArray(files))
    if (!report) {
        // The check prints its reason as the report. A log of a batch must hold it.
        if (runner.log !== undefined && stdout) runner.line(stdout.trim())
        throw failure(step, result) ?? new Error('the check printed no report')
    }
    const outcome = checkOutcome(report, step.allowFindings)
    for (const line of outcome.lines) runner.line(line)
    return { findings: report.files.flatMap((file) => file.diagnostics.map(({ severity, code, message, time, until }) => ({ severity, code, message, time, until }))), ...(outcome.stop ? { stop: outcome.stop } : {}) }
}

async function runStep(step: NarratedStep, request: NarratedRequest, runner: StepRunner): Promise<void> {
    const release = await runner.turn?.(step.label)
    try {
        const result = await runCommand(step.command, step.args, request, runner, stepEnvironment(request, step.kind === 'run' ? step.env : undefined), step.aside ? 'aside' : 'shown')
        if (runner.signal?.aborted) throw stopped()
        const failed = failure(step, result)
        if (failed) throw failed
    } finally {
        release?.()
    }
}

/** Check the files of the film with the `verify` tool, and read the particulars that it prints. Its problems go to the error stream. */
export async function readParticulars(request: NarratedRequest, runner: StepRunner, step: string = request.command): Promise<NarratedParticulars> {
    const verify = tool('verify', request.folder, ['--step', step, '--json'])
    const result = await runCommand(verify.command, verify.args, request, runner, stepEnvironment(request), 'kept')
    if (result.error) throw failure(verify, result)!
    if (runner.signal?.aborted) throw stopped()
    if (result.status !== 0) throw new Error(`vizmatic narrated ${request.command} did not start: the lines above say what to correct in ${request.shown}.`)
    return JSON.parse(result.stdout) as NarratedParticulars
}

/** A build that stopped: the step, and what the check found when the check is the reason. */
export class BuildError extends Error {
    constructor(message: string, readonly step: string, readonly findings?: CheckFinding[]) {
        super(message)
        this.name = 'BuildError'
    }
}

export interface BuildResult {
    film: NarratedParticulars
    ran: string[]
    skipped: string[]
    /** What the check found. Undefined when no check ran. */
    findings?: CheckFinding[]
    /** Keep what the build made, for a later one with --changed. The last step of a build: `poster` is true when it drew the poster. */
    keep(poster?: boolean): Promise<void>
}

/** What film.json says that a build must know before its tools run. A wrong value is for the check of the files. */
export interface FilmJson {
    entry: string
    output: string
    inputs: string[]
    env: string[]
}

export function readFilmJson(folder: string): FilmJson {
    const path = join(folder, 'film.json')
    let given: Record<string, unknown> = {}
    if (existsSync(path)) {
        try {
            given = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
        } catch (error) {
            throw new Error(`film.json is not JSON: ${(error as Error).message}`)
        }
        if (typeof given !== 'object' || given === null || Array.isArray(given)) throw new Error('film.json does not hold one object')
    }
    const list = (key: string): string[] => (Array.isArray(given[key]) ? (given[key] as unknown[]).filter((item): item is string => typeof item === 'string') : [])
    const entry = typeof given.entry === 'string' ? given.entry : 'film.ts'
    const output = given.output ?? basename(entry).replace(/\.[^.]+$/, '')
    // The name goes into the paths of files, also before the tools check it.
    if (typeof output !== 'string' || !FILE_NAME.test(output)) throw new Error(`film.json: output: ${JSON.stringify(output)} is not a name for a movie. Give letters, digits, hyphens, dots and underscores, without a folder and without .mp4, such as "My-Film"`)
    return { entry, output, inputs: list('inputs'), env: list('env') }
}

/** The movie of a build, for its record. */
export function filmMovie(request: NarratedRequest): FilmMovie {
    const { folder } = request, film = readFilmJson(folder), asked = value(request, '--quality'), draft = request.options.has('--draft') || asked === 'draft'
    return { folder, entry: film.entry, name: movieName(film, draft, scenesOf(request)), options: movieOptions(request, draft, asked), inputs: film.inputs, env: film.env }
}

/** Is the movie of a build current? A movie of some scenes is always made again. */
export async function buildState(request: NarratedRequest): Promise<MovieState & { name: string }> {
    const movie = filmMovie(request)
    if (scenesOf(request).length > 0) return { name: movie.name, current: false, poster: false, why: 'a movie of some scenes is always made again' }
    return { name: movie.name, ...await movieState(movie, request.options.has('--allow-findings')) }
}

/**
 * Run a build: each step that has work to do, in order. The voice step and the score step can change the timing, so
 * the steps after them are planned again. Returns the names of the steps that ran and of those that did not.
 */
export async function runBuild(request: NarratedRequest, self: readonly string[], dryRun: boolean, runner: StepRunner, onStep?: (label: string) => void): Promise<BuildResult> {
    // A film.json that cannot be read is for the check of the files, which names each mistake.
    const before = dryRun ? undefined : await (async () => filmHashes(filmMovie(request)))().catch(() => undefined)
    const written = { film: -1, sound: -1 }
    let film = await readParticulars(request, runner)
    const movie = filmMovie(request)
    let steps = buildSteps(request, film, self)
    const ran: string[] = [], skipped: string[] = []
    let timingHash: string | undefined
    let voiceRan = false
    let findings: CheckFinding[] | undefined
    let scoreWork: ScoreWork | undefined
    let beatMoved = false
    for (let index = 0; index < steps.length; index++) {
        let step = steps[index]!
        runner.line(stepLine(step))
        onStep?.(step.label)
        if (!dryRun && step.label !== 'before' && written.film < 0) written.film = await lastWrite(movie, 'film')
        if (!dryRun && step.kind === 'check') written.sound = await lastWrite(movie, 'sound')
        if (step.skip !== undefined) {
            skipped.push(step.label)
        } else {
            if (step.label === 'render' && !dryRun) {
                // The record gets the timing as it was before the render, so a timing that changed in between is not taken for the timing of the picture.
                timingHash = createHash('sha256').update(readFileSync(join(request.folder, 'timing.json'))).digest('hex')
                // The old records go before the render starts. A build that stops at any point then leaves a movie
                // with no record, which the resound and sync steps refuse, and never a new picture beside an old record.
                const name = step.args[step.args.indexOf('--name') + 1]!
                rmSync(join(request.folder, 'dist', `${name}.timing.json`), { force: true })
                await removeBuildRecord(request.folder, name)
            }
            if (step.label === 'record' && timingHash) step = { ...step, args: [...step.args, '--timing', timingHash] }
            runner.line(`> ${shown(step)}`)
            if (!dryRun) {
                try {
                    if (step.kind === 'check') {
                        const outcome = await runCheck(step, request, runner)
                        findings = outcome.findings
                        if (outcome.stop) throw new BuildError(outcome.stop, step.label, outcome.findings)
                    } else if (step.kind === 'cost') {
                        const stop = await runCost(step, request, runner)
                        if (stop) throw new BuildError(stop, step.label, findings)
                    } else {
                        await runStep(step, request, runner)
                    }
                } catch (error) {
                    if (error instanceof BuildError || (error as Error).name === 'AbortError') throw error
                    throw new BuildError((error as Error).message, step.label, findings)
                }
            }
            ran.push(step.label)
        }
        // After the voice, the timing and its takes are current, and after the score, the timing is on its beat: read what the next steps need.
        if (step.label === 'voice' && !dryRun) {
            voiceRan = step.skip === undefined
            film = await readParticulars(request, runner, film.score ? 'score' : 'render')
            steps = buildSteps(request, film, self, voiceRan)
        }
        if (step.label === 'score' && !dryRun) {
            const work = { ran: step.skip === undefined, moved: beatMoved || (film.score?.moves ?? false) }
            film = await readParticulars(request, runner, 'render')
            steps = buildSteps(request, film, self, voiceRan, work)
            scoreWork = work
        }
        if ((step.label === 'marks' || step.label === 'beat') && !dryRun) {
            // The beat step put the timing on the beat, so the score step after it has nothing to move.
            if (step.label === 'beat') beatMoved = step.skip === undefined
            film = await readParticulars(request, runner, 'render')
            steps = buildSteps(request, film, self, voiceRan, scoreWork)
        }
    }
    const keep = async (poster = false): Promise<void> => {
        if (scenesOf(request).length > 0 || !findings) return
        const why = await writeBuildRecord(filmMovie(request), { before, written, findings, length: film.length, poster })
        if (why) runner.line(`build: this build has no record, so the next one with --changed makes the movie again: ${why}`)
    }
    return { film, ran, skipped, keep, ...(findings ? { findings } : {}) }
}

/** The check of a film alone, with motion. Its findings do not stop anything. */
export async function runCheckOnly(request: NarratedRequest, self: readonly string[], runner: StepRunner, onStep?: (label: string) => void): Promise<{ film: NarratedParticulars; findings: CheckFinding[] }> {
    const film = await readParticulars(request, runner)
    const [node, ...script] = self, check = checkArgs(request, film, ['--motion'])
    const step = { kind: 'check' as const, label: 'check', command: node!, args: [...script, ...check], words: ['vizmatic', ...check], allowFindings: true }
    onStep?.(step.label)
    runner.line(`> ${shown(step)}`)
    const { findings } = await runCheck(step, request, runner)
    if (runner.signal?.aborted) throw stopped()
    return { film, findings }
}

const POSTER_FILM = '.poster-film.ts'
/** How long the poster of a film has to arrive, in seconds, and the moment of the still. */
const POSTER_INTRO = 1, POSTER_STILL = 0.65

/**
 * Write poster.png. `scenes/poster.ts` draws it, as an intro does, or it is a film of its own with a default export.
 * A film with no such file gives the moment that it names, or one at rest that shows much.
 */
export async function makePoster(request: NarratedRequest, film: NarratedParticulars, self: readonly string[], runner: StepRunner, dryRun = false): Promise<void> {
    const source = join(request.folder, POSTER_SOURCE), made = join('dist', '.poster')
    const text = existsSync(source) ? readFileSync(source, 'utf8') : ''
    const whole = /export\s+default\b/.test(text)
    const wrapper = !whole && /export\s+(?:const|let|function)\s+poster\b|export\s*\{[^}]*\bposter\b/.test(text)
    if (text && !whole && !wrapper) throw new Error(`${POSTER_SOURCE} draws no poster. Export a function from it, as for an intro: export const poster: IntroFunction = (s, film) => { ... }. Or export a film: export default film({ ... }, (s) => { ... })`)
    const entry = wrapper ? POSTER_FILM : text ? POSTER_SOURCE : film.entry
    const frame = value(request, '--frame'), width = value(request, '--width')
    const step = vizmatic(self, 'poster', [
        'film', entry, '--name', 'poster', ...(frame === undefined ? ['--format', 'png'] : ['--frame', frame]),
        '--width', width ?? '1920', '--look', film.look, '--out', made, ...solidsArgs(request, film),
    ])
    runner.line(`> ${shown(step)}`)
    if (dryRun) return
    try {
        if (wrapper) {
            writeFileSync(join(request.folder, entry), `import { film } from 'vizmatic/stage'
import { poster } from './scenes/poster'
export default film({ width: 1920, height: 1080, bleed: true, poster: ${POSTER_STILL} }, (s) => {
    poster(s, { intro: ${POSTER_INTRO}, gap: 0, tail: 0, end: ${POSTER_INTRO} })
    s.wait(Math.max(0, ${POSTER_INTRO} - s.time))
})
`)
        }
        await runStep(step, request, runner)
        const still = readdirSync(join(request.folder, made)).find((name) => name.endsWith('.png'))
        if (!still) throw new Error('the step "poster" wrote no picture')
        renameSync(join(request.folder, made, still), join(request.folder, 'poster.png'))
        runner.line('poster: poster.png is written.')
    } finally {
        if (wrapper) rmSync(join(request.folder, entry), { force: true })
        rmSync(join(request.folder, made), { recursive: true, force: true })
    }
}

/**
 * Take the folder for one run, and return how to give it back. Two runs at once on one folder can spoil a
 * movie: a resound that started before a build ends puts the old picture over the new one. The lock names
 * the run that holds it. A lock of a run that is gone, such as one that was stopped, is taken over.
 */
export function lockFolder(request: NarratedRequest): () => void {
    const path = join(request.folder, '.narrated.lock')
    for (;;) {
        try {
            writeFileSync(path, `vizmatic narrated ${request.command}, process ${process.pid}`, { flag: 'wx' })
            return () => rmSync(path, { force: true })
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
            let other = ''
            try {
                other = readFileSync(path, 'utf8')
            } catch (readError) {
                if ((readError as NodeJS.ErrnoException).code === 'ENOENT') continue
                throw readError
            }
            const pidMatch = /process (\d+)$/.exec(other.trim())
            if (!pidMatch) {
                // Another process may have just created the file before flushing its contents.
                const deadline = Date.now() + 50
                while (Date.now() < deadline) { /* brief yield */ }
                try {
                    other = readFileSync(path, 'utf8')
                } catch (readError) {
                    if ((readError as NodeJS.ErrnoException).code === 'ENOENT') continue
                    throw readError
                }
            }
            const parsedPid = Number(/process (\d+)$/.exec(other.trim())?.[1])
            const alive = (pid: number) => {
                if (!Number.isInteger(pid) || pid <= 0) return false
                try { process.kill(pid, 0); return true } catch { return false }
            }
            if (alive(parsedPid)) {
                throw new Error(`Another run works on ${request.shown}: ${other}. Two runs at once on one folder can spoil a movie. Wait for that run to end, then run this command again.`)
            }
            rmSync(path, { force: true })
        }
    }
}

/** Run one command of `vizmatic narrated`. The lines about the steps go to the error stream, so the output of a step that prints data stays data. */
export async function runNarratedCommand(argv: readonly string[]): Promise<void> {
    if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
        console.log(usageText())
        return
    }
    if (argv[0] === 'batch') return (await import('./narrated-batch')).runBatchCommand(argv.slice(1), commandLine())
    if (argv[0] === 'gallery') return (await import('./narrated-gallery')).runGalleryCommand(argv.slice(1))
    const request = parseNarratedArgs(argv)
    if (!existsSync(request.folder)) throw new Error(`${relative(process.cwd(), request.folder) || request.folder} is not a folder. Give the folder of the film.`)
    const dryRun = request.options.has('--dry-run')
    const unlock = dryRun ? () => {} : lockFolder(request)
    // A step stops in its own time: the render ends its encoder, and removes the file that it did not finish.
    const controller = new AbortController()
    const stop = () => controller.abort()
    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    try {
        await runLocked(request, dryRun, terminal(controller.signal))
    } finally {
        process.removeListener('SIGINT', stop)
        process.removeListener('SIGTERM', stop)
        unlock()
    }
}

/** How to run this command line again, for the check and the render. */
const commandLine = (): string[] => [process.execPath, ...process.execArgv, process.argv[1]!]

async function runLocked(request: NarratedRequest, dryRun: boolean, runner: StepRunner): Promise<void> {
    const self = commandLine()
    if (request.command === 'build') {
        const draft = request.options.has('--draft') || value(request, '--quality') === 'draft'
        if (request.options.has('--changed')) {
            const state = await buildState(request), movie = join('dist', `${state.name}.mp4`)
            runner.line(state.current ? `build: ${movie} is current: ${state.why} since its build. Without --changed, the build makes it again.` : `build: ${movie} is made again: ${state.why}`)
            if (state.current) {
                if (!dryRun) console.log(join(relative(process.cwd(), request.folder), movie))
                return
            }
        }
        const { film, ran, skipped, keep } = await runBuild(request, self, dryRun, runner)
        if (!dryRun) await keep()
        const scenes = film.scenes.map((scene) => scene.id).filter((id) => scenesOf(request).includes(id))
        const list = (names: readonly string[]) => (names.length > 0 ? [...new Set(names)].join(', ') : 'none')
        runner.line(`build: ${dryRun ? 'runs' : 'ran'} ${list(ran)}. Skipped: ${list(skipped)}.`)
        runner.line(buildReport(film, draft, existsSync(join(request.folder, 'dist', `${film.output}.mp4`)), dryRun ? 'writes' : 'wrote', scenes))
        if (!dryRun) console.log(join(relative(process.cwd(), request.folder), 'dist', `${movieName(film, draft, scenes)}.mp4`))
        return
    }
    const film = await readParticulars(request, runner)
    if (request.command === 'poster') {
        await makePoster(request, film, self, runner, dryRun)
        return
    }
    const needsTiming = request.command === 'stills' && !request.options.has('--frame') || request.command === 'cost' && request.options.has('--scene')
    const timing = needsTiming ? JSON.parse(await readFile(join(request.folder, 'timing.json'), 'utf8')) as NarrationTiming : undefined
    for (const step of planNarrated(request, film, self, timing)) {
        runner.line(`> ${shown(step)}`)
        if (!dryRun) await runStep(step, request, runner)
    }
}
