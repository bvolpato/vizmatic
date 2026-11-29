/**
 * `vizmatic narrated gallery <root> --out <folder>`: one page to review the films under a folder.
 *
 * The page plays the movies where they are, so it is small and it is ready in seconds. `--copy` puts the movies beside
 * the page, for a page that goes to another place.
 */
import { execFile } from 'child_process'
import { createHash } from 'crypto'
import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { readFile } from 'fs/promises'
import { availableParallelism } from 'os'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { findFilms, type FilmReport, type FoundFilm } from './narrated-batch'
import { movieName, readFilmJson } from './narrated-cli'
import { galleryPage, type Gallery, type GalleryFilm } from './narrated-gallery-page'
import { fileHash, readBuildRecord } from './narrated-record'

interface GalleryArgs {
    root: string
    shown: string
    out: string
    draft: boolean
    copy: boolean
    title?: string
}

export function parseGalleryArgs(argv: readonly string[]): GalleryArgs {
    const [shown, ...rest] = argv
    if (!shown || shown.startsWith('--')) throw new Error('vizmatic narrated gallery needs the folder that holds the films, such as: vizmatic narrated gallery videos --out review')
    const args: Omit<GalleryArgs, 'out'> & { out?: string } = { root: resolve(shown), shown, draft: false, copy: false }
    for (let i = 0; i < rest.length; i++) {
        const arg = rest[i]!
        if (arg === '--draft') args.draft = true
        else if (arg === '--copy') args.copy = true
        else if (arg === '--out' || arg === '--title') {
            const given = rest[++i]
            if (given === undefined || given.startsWith('--')) throw new Error(`${arg} needs a value`)
            if (arg === '--out') args.out = resolve(given)
            else args.title = given
        } else throw new Error(`${arg.startsWith('--') ? 'Unknown option' : 'One word too many:'} ${arg} for vizmatic narrated gallery. Its options are: --out, --draft, --copy, --title`)
    }
    if (!args.out) throw new Error('vizmatic narrated gallery needs the folder of the page: --out <folder>')
    return args as GalleryArgs
}

function run(command: string, args: readonly string[]): Promise<string | undefined> {
    return new Promise((done) => execFile(command, args, { maxBuffer: 64 * 1024 * 1024 }, (error, stdout) => done(error ? undefined : stdout)))
}

/** The cues of a WebVTT file. */
export function readVtt(text: string): GalleryFilm['captions'] {
    const seconds = (stamp: string) => stamp.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
    const cues: GalleryFilm['captions'] = []
    for (const block of text.replaceAll('\r\n', '\n').split(/\n{2,}/)) {
        const lines = block.split('\n'), at = lines.findIndex((line) => line.includes('-->'))
        const times = at < 0 ? null : /([\d:.]+)\s+-->\s+([\d:.]+)/.exec(lines[at]!)
        if (times) cues.push({ from: seconds(times[1]!), to: seconds(times[2]!), text: lines.slice(at + 1).join('\n').replaceAll('--&gt;', '-->') })
    }
    return cues.filter((cue) => cue.text.trim() !== '' && Number.isFinite(cue.from) && cue.to > cue.from)
}

/** The address of a file from the page. */
const address = (from: string, path: string): string => relative(from, path).split(sep).map((part) => (part === '..' ? part : encodeURIComponent(part))).join('/')

interface Probe {
    format?: { duration?: string; tags?: { title?: string } }
    streams?: { codec_type?: string; width?: number; height?: number; r_frame_rate?: string }[]
    chapters?: { start_time: string; tags?: { title?: string } }[]
}

/** A small picture of a film, from its poster or from a moment of its movie. */
async function thumbnail(source: string, at: number | undefined, target: string): Promise<boolean> {
    mkdirSync(dirname(target), { recursive: true })
    // A name with a percent sign is a name, and not a pattern of many files.
    const input = at === undefined ? ['-f', 'image2', '-pattern_type', 'none', '-i', source] : ['-ss', at.toFixed(3), '-i', source]
    const made = await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...input, '-frames:v', '1', '-update', '1', '-vf', 'scale=640:-2:flags=lanczos', '-q:v', '3', target])
    return made !== undefined && existsSync(target)
}

/** What the last batches said of a film: why its movie is an old one, and what the check found. A build that came after a report makes it void. */
function lastReports(film: FoundFilm, names: readonly string[], shown: string | undefined): { failed?: FilmReport; check?: FilmReport['check'] } {
    const at = (name: string, kind: string) => join(film.folder, 'dist', `${name}.${kind}.json`)
    const time = (name: string, kind: string) => (existsSync(at(name, kind)) ? statSync(at(name, kind)).mtimeMs : 0)
    const reports = names.flatMap((name) => ['batch', 'check'].map((kind) => ({ name, kind, time: time(name, kind) })))
        .filter((one) => one.time > 0 && (one.kind === 'check' ? names : [one.name]).every((name) => time(name, 'build') <= one.time))
        .sort((a, b) => b.time - a.time)
        .flatMap(({ name, kind }) => {
            try {
                return [{ name, kind, report: JSON.parse(readFileSync(at(name, kind), 'utf8')) as FilmReport }]
            } catch {
                return []
            }
        })
    // A draft that failed does not make the delivered movie an old one, and a check with no error does not make a movie new.
    const last = [reports.find(({ name, kind }) => kind === 'batch' && (shown === undefined || name === shown)), reports.find(({ kind }) => kind === 'check')]
    return { failed: reports.find((one) => last.includes(one) && one.report.result === 'failed')?.report, check: reports.find((one) => one.report.check)?.report.check }
}

const emptyFilm = (film: FoundFilm): GalleryFilm => ({
    id: film.id, title: film.meta.title ?? film.id, description: film.meta.description ?? '', category: film.meta.category ?? '',
    folder: relative(process.cwd(), film.folder) || '.', length: 0, draft: false, version: '', chapters: [], captions: [],
})

async function galleryFilm(film: FoundFilm, args: GalleryArgs): Promise<GalleryFilm> {
    const { output } = readFilmJson(film.folder), delivered = movieName({ output }, false), draftName = movieName({ output }, true)
    const there = (name: string) => existsSync(join(film.folder, 'dist', `${name}.mp4`))
    const name = (args.draft ? [draftName, delivered] : [delivered, draftName]).find(there)
    const movie = name === undefined ? undefined : join(film.folder, 'dist', `${name}.mp4`)
    const made: GalleryFilm = { ...emptyFilm(film), draft: name === draftName }
    const last = lastReports(film, [delivered, draftName], name)
    if (last.failed) made.failed = last.failed.error ?? 'see its log'
    if (last.check) made.check = { errors: last.check.errors, warnings: last.check.warnings, findings: last.check.findings.map(({ severity, code, message, time }) => ({ severity, code, message, time })) }
    // The folders of the films are folders here too, so two films never have one file.
    const thumb = join(args.out, 'posters', ...`${film.id}.jpg`.split('/')), poster = ['poster.png', 'poster.jpg'].map((one) => join(film.folder, one)).find(existsSync)
    if (movie !== undefined && name !== undefined) {
        const probe = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', movie]) ?? '{}') as Probe
        const video = probe.streams?.find((stream) => stream.codec_type === 'video')
        if (!video) throw new Error(`${relative(process.cwd(), movie)} has no picture that ffprobe can read. Build the film again: vizmatic narrated build ${made.folder}`)
        const [frames, per] = (video.r_frame_rate ?? '0/1').split('/').map(Number)
        const bytes = statSync(movie).size
        made.length = Number(probe.format?.duration ?? 0)
        made.title = film.meta.title ?? probe.format?.tags?.title ?? film.id
        made.picture = `${video.width} × ${video.height}, ${Math.round(frames! / per!)} fps`
        made.bytes = bytes
        made.chapters = (probe.chapters ?? []).map((chapter) => ({ title: chapter.tags?.title ?? '', time: Number(chapter.start_time) }))
        const beside = await readFile(join(film.folder, 'dist', `${name}.vtt`), 'utf8').catch(() => undefined)
        made.captions = readVtt(beside ?? await run('ffmpeg', ['-nostdin', '-v', 'error', '-i', movie, '-map', '0:s:0?', '-f', 'webvtt', '-']) ?? '')
        // A verdict is of one file.
        made.version = (await fileHash(movie) ?? '').slice(0, 16)
        const record = await readBuildRecord(film.folder, name)
        if (record && !last.check && record.outputs[`${name}.mp4`]?.startsWith(made.version)) {
            const { findings } = record
            const errors = findings.filter((found) => found.severity === 'error').length
            made.check = { errors, warnings: findings.length - errors, findings: findings.map(({ severity, code, message, time }) => ({ severity, code, message, time })) }
        }
        if (args.copy) {
            const target = join(args.out, 'movies', ...`${film.id}.mp4`.split('/'))
            mkdirSync(dirname(target), { recursive: true })
            copyFileSync(movie, target, constants.COPYFILE_FICLONE)
            made.movie = address(args.out, target)
        } else {
            made.movie = address(args.out, movie)
        }
        // The middle of a film shows more than its first frame, which can be a title card or black.
        if (!poster && await thumbnail(movie, Math.min(film.meta.thumbnailAt ?? made.length * 0.4, Math.max(0, made.length - 0.1)), thumb)) made.poster = address(args.out, thumb)
    }
    if (poster && await thumbnail(poster, undefined, thumb)) made.poster = address(args.out, thumb)
    return made
}

export async function buildGallery(args: GalleryArgs): Promise<{ gallery: Gallery; page: string; warnings: string[] }> {
    const films = findFilms(args.root)
    if (films.length === 0) throw new Error(`${args.shown} holds no film: no folder in it has a film.json.`)
    const made = new Array<GalleryFilm>(films.length)
    const queue = films.map((film, index) => [film, index] as const)
    await Promise.all(Array.from({ length: Math.min(6, availableParallelism()) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
            const [film, index] = next
            try {
                made[index] = await galleryFilm(film, args)
                // The movie of a film with a mistake in meta.json is there, and the page says what the mistake is.
                if (film.problem) made[index].failed = film.problem
            } catch (error) {
                // One film with a mistake in a file does not keep the others from the page.
                made[index] = { ...emptyFilm(film), failed: (error as Error).message }
            }
        }
    }))
    const gallery: Gallery = {
        // Two folders of films on one machine are two galleries in a browser. The page does not say where the folder is.
        id: createHash('sha256').update(args.root).digest('hex').slice(0, 16),
        title: args.title ?? `Films of ${basename(args.root)}`,
        films: made,
    }
    mkdirSync(args.out, { recursive: true })
    const page = join(args.out, 'index.html')
    writeFileSync(page, galleryPage(gallery))
    return { gallery, page, warnings: films.flatMap((film) => film.warnings.map((warning) => `${film.id}: ${warning}`)) }
}

export async function runGalleryCommand(argv: readonly string[]): Promise<void> {
    const args = parseGalleryArgs(argv)
    if (!existsSync(args.root) || !statSync(args.root).isDirectory()) throw new Error(`${args.shown} is not a folder. Give the folder that holds the films.`)
    const { gallery, page, warnings } = await buildGallery(args)
    const built = gallery.films.filter((film) => film.movie).length
    console.log(relative(process.cwd(), page))
    for (const warning of warnings) console.error(`gallery: ${warning}`)
    console.error(`gallery: ${gallery.films.length} films, ${built} with a movie. Open the page in a browser${args.copy ? ', from any place: the movies are beside it.' : '. It plays the movies where they are, so keep the folders together.'}`)
}
