/**
 * `vizmatic narrated gallery <root> --out <folder>`: one page to review the films under a folder.
 *
 * The page plays the movies where they are, so it is small and it is ready in seconds. `--copy` puts the movies beside
 * the page, for a page that goes to another place.
 */
import { execFile } from 'child_process'
import { createHash } from 'crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs'
import { readFile } from 'fs/promises'
import { availableParallelism } from 'os'
import { basename, dirname, join, relative, resolve, sep } from 'path'
import { findFilms, movieOf, type FilmReport, type FoundFilm } from './narrated-batch'
import { galleryPage, type Gallery, type GalleryFilm } from './narrated-gallery-page'
import { readBuildRecord } from './narrated-record'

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

/** A small picture of a film. It is made again when the poster or the movie is newer. */
async function thumbnail(source: string, at: number | undefined, target: string): Promise<boolean> {
    if (existsSync(target) && statSync(target).mtimeMs >= statSync(source).mtimeMs) return true
    mkdirSync(dirname(target), { recursive: true })
    const made = await run('ffmpeg', ['-nostdin', '-v', 'error', '-y', ...(at === undefined ? [] : ['-ss', at.toFixed(3)]), '-i', source, '-frames:v', '1', '-update', '1', '-vf', 'scale=640:-2:flags=lanczos', '-q:v', '3', target])
    return made !== undefined && existsSync(target)
}

/** What the last batch said of a film, unless a build of the film came after it. */
function lastReport(film: FoundFilm, names: readonly string[]): FilmReport | undefined {
    const time = (path: string) => (existsSync(path) ? statSync(path).mtimeMs : 0)
    const at = (name: string, kind: string) => join(film.folder, 'dist', `${name}.${kind}.json`)
    const name = [...names].sort((a, b) => time(at(b, 'batch')) - time(at(a, 'batch')))[0]!
    const said = time(at(name, 'batch'))
    if (said === 0 || names.some((one) => time(at(one, 'build')) > said)) return undefined
    try {
        return JSON.parse(readFileSync(at(name, 'batch'), 'utf8')) as FilmReport
    } catch {
        return undefined
    }
}

const emptyFilm = (film: FoundFilm): GalleryFilm => ({
    id: film.id, title: film.meta.title ?? film.id, description: film.meta.description ?? '', category: film.meta.category ?? '',
    folder: relative(process.cwd(), film.folder) || '.', length: 0, draft: false, version: '', chapters: [], captions: [],
})

async function galleryFilm(film: FoundFilm, args: GalleryArgs): Promise<GalleryFilm> {
    const delivered = movieOf(film, false).name, draftName = movieOf(film, true).name
    const there = (name: string) => existsSync(join(film.folder, 'dist', `${name}.mp4`))
    const name = (args.draft ? [draftName, delivered] : [delivered, draftName]).find(there)
    const movie = name === undefined ? undefined : join(film.folder, 'dist', `${name}.mp4`)
    const made: GalleryFilm = { ...emptyFilm(film), draft: name === draftName }
    const last = lastReport(film, [delivered, draftName])
    if (last?.result === 'failed') made.failed = last.error ?? 'see its log'
    if (last?.check) made.check = { errors: last.check.errors, warnings: last.check.warnings, findings: last.check.findings.map(({ severity, code, message, time }) => ({ severity, code, message, time })) }
    const file = `${film.id.replaceAll('/', '--')}.jpg`, poster = ['poster.png', 'poster.jpg'].map((one) => join(film.folder, one)).find(existsSync)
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
        const record = await readBuildRecord(film.folder, name)
        // The movie of another build has another picture or another sound, and a verdict is of one movie.
        made.version = createHash('sha256').update(record ? `${record.picture} ${record.sound}` : `${bytes} ${made.length}`).digest('hex').slice(0, 12)
        if (record?.check && !last?.check) {
            const { findings } = record.check
            const errors = findings.filter((found) => found.severity === 'error').length
            made.check = { errors, warnings: findings.length - errors, findings: findings.map(({ severity, code, message, time }) => ({ severity, code, message, time })) }
        }
        if (args.copy) {
            const target = join(args.out, 'movies', `${film.id.replaceAll('/', '--')}.mp4`)
            mkdirSync(dirname(target), { recursive: true })
            if (!existsSync(target) || statSync(target).size !== bytes || statSync(target).mtimeMs < statSync(movie).mtimeMs) copyFileSync(movie, target)
            made.movie = address(args.out, target)
        } else {
            made.movie = address(args.out, movie)
        }
        // The middle of a film shows more than its first frame, which can be a title card or black.
        if (!poster && await thumbnail(movie, Math.min(film.meta.posterAt ?? made.length * 0.4, Math.max(0, made.length - 0.1)), join(args.out, 'posters', file))) made.poster = `posters/${encodeURIComponent(file)}`
    }
    if (poster && await thumbnail(poster, undefined, join(args.out, 'posters', file))) made.poster = `posters/${encodeURIComponent(file)}`
    return made
}

export async function buildGallery(args: GalleryArgs): Promise<{ gallery: Gallery; page: string }> {
    const films = findFilms(args.root)
    if (films.length === 0) throw new Error(`${args.shown} holds no film: no folder in it has a film.json.`)
    const made = new Array<GalleryFilm>(films.length)
    const queue = films.map((film, index) => [film, index] as const)
    await Promise.all(Array.from({ length: Math.min(6, availableParallelism()) }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
            const [film, index] = next
            try {
                if (film.problem) throw new Error(film.problem)
                made[index] = await galleryFilm(film, args)
            } catch (error) {
                // One film with a mistake in a file does not keep the others from the page.
                made[index] = { ...emptyFilm(film), failed: (error as Error).message }
            }
        }
    }))
    const gallery: Gallery = {
        // Two folders of films on one machine are two galleries in a browser.
        id: `${basename(dirname(args.root))}/${basename(args.root)}`,
        title: args.title ?? `Films of ${basename(args.root)}`,
        films: made,
    }
    mkdirSync(args.out, { recursive: true })
    const page = join(args.out, 'index.html')
    writeFileSync(page, galleryPage(gallery))
    return { gallery, page }
}

export async function runGalleryCommand(argv: readonly string[]): Promise<void> {
    const args = parseGalleryArgs(argv)
    if (!existsSync(args.root) || !statSync(args.root).isDirectory()) throw new Error(`${args.shown} is not a folder. Give the folder that holds the films.`)
    const { gallery, page } = await buildGallery(args)
    const built = gallery.films.filter((film) => film.movie).length
    console.log(relative(process.cwd(), page))
    console.error(`gallery: ${gallery.films.length} films, ${built} with a movie. Open the page in a browser${args.copy ? ', from any place: the movies are beside it.' : '. It plays the movies where they are, so keep the folders together.'}`)
}
