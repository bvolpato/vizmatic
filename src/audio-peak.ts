import { spawn } from 'child_process'

/** The highest true peak of the sound of a film after its codec, in dBFS. A player that decodes it has room for what its own filters add. */
export const AUDIO_PEAK = -1.5
/** A meter shows one decimal, so a figure that is nearer to the limit than this is on it. */
const NEAR = 0.05
/** What a codec adds to a sound is some tenths of a decibel. A film must stay within half a LU of its loudness, so no more is taken from it. */
const MOST = 0.5
const TRIES = 3

/** What a meter says of the sound of a movie, after its codec. */
export interface MovieSound {
    /** The true peak after the codec, in dBFS. */
    truePeak: number
    /** The limit that it is measured against. */
    limit: number
    /** The decibels that the sound is lower than its file, so that its peaks stay under the limit after the codec. */
    lowered?: number
    /** The true peak of the sound before the codec, when the movie is over the limit. */
    source?: number
    /** Why the sound was not encoded lower, when that was tried and failed. The movie has the sound of its file. */
    problem?: string
}

/** The true peak of a sound in dBFS (BS.1770), or undefined when this FFmpeg cannot measure it. `input` is the input as FFmpeg takes it. */
export function measureTruePeak(ffmpegPath: string, input: readonly string[], signal?: AbortSignal): Promise<number | undefined> {
    return new Promise((done, fail) => {
        // The meter writes a line for each tenth of a second, and its summary last. Only the summary is kept.
        const child = spawn(ffmpegPath, ['-hide_banner', '-nostdin', '-nostats', ...input, '-map', '0:a:0', '-af', 'ebur128=peak=true:framelog=verbose', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'], signal })
        let said = ''
        child.stderr.on('data', (chunk: Buffer) => { said = (said + chunk.toString()).slice(-8192) })
        child.once('error', (error) => (signal?.aborted ? fail(error) : done(undefined)))
        child.once('close', () => {
            const peak = /Peak:\s*(-?[\d.]+|-inf) dBFS/.exec(said.slice(Math.max(0, said.lastIndexOf('Summary:'))))?.[1]
            done(peak === undefined ? undefined : peak === '-inf' ? -Infinity : Number(peak))
        })
    })
}

/**
 * How many decibels to take from a sound so that its true peak stays at a limit after the codec. `encode` encodes the sound
 * that many decibels lower and measures it, and `source` is the true peak before the codec. A sound that is over the limit
 * before the codec is as its author made it, and stays.
 */
export async function lowerForPeak(limit: number, encode: (lower: number) => Promise<number | undefined>, source: () => Promise<number | undefined>): Promise<number> {
    let lower = 0
    for (let turn = 0; turn <= TRIES; turn++) {
        const peak = await encode(lower)
        if (peak === undefined || peak <= limit + NEAR) return lower
        if (turn === 0) {
            const before = await source()
            if (before === undefined || before > limit + NEAR) return 0
        }
        const more = Math.round((lower + peak - limit + NEAR) * 100) / 100
        if (more > MOST) return 0
        lower = more
    }
    return lower
}

/** The input of FFmpeg for the part of a sound that a movie has. */
export const soundInput = (audioPath: string, offset: number | undefined, seconds: number): string[] => [...(offset ? ['-ss', String(offset)] : []), '-t', String(seconds), '-i', audioPath]

/** Measure the sound of a finished movie. `file` is the sound that it was made from, and is measured only when the movie is over the limit. */
export async function measureSound(ffmpegPath: string, movie: string, file: readonly string[], limit: number, made: Pick<MovieSound, 'lowered' | 'problem'> = {}, signal?: AbortSignal): Promise<MovieSound | undefined> {
    const truePeak = await measureTruePeak(ffmpegPath, ['-i', movie], signal)
    if (truePeak === undefined) return undefined
    const source = truePeak > limit + NEAR ? await measureTruePeak(ffmpegPath, file, signal) : undefined
    return { truePeak, limit, ...made, ...(source === undefined ? {} : { source }) }
}

/** One line for the sound of a movie: that its peak is right, what was done for it, or what to do. `held` says that the limit was asked for. */
export function soundLine(sound: MovieSound, audioPath: string, held: boolean): string {
    const db = (value: number) => `${value === -Infinity ? '-inf' : value.toFixed(1)} dBFS`
    const { truePeak, limit, lowered, source, problem } = sound, over = truePeak > limit + NEAR
    const line = `sound: true peak ${db(truePeak)} after the codec, ${over ? `${(truePeak - limit).toFixed(1)} dB over the limit of ${limit}` : `limit ${limit}`}`
    if (lowered !== undefined) return `${line}. The codec raises the peaks of ${audioPath}, so its sound is ${lowered.toFixed(2)} dB lower in the movie.`
    const failed = problem === undefined ? '' : ` The sound could not be encoded lower, so the movie has it as it is: ${problem}`
    if (!over) return `${line}${failed && `.${failed}`}`
    if (source === undefined) return `${line}.${failed || ' Give a sound with lower peaks.'}`
    if (source > limit + NEAR) return `${line}. ${audioPath} has ${db(source)} before the codec: lower its peaks by ${(source - limit + NEAR).toFixed(1)} dB, or allow them with --audio-peak.${failed}`
    const adds = `${line}. ${audioPath} has ${db(source)} before the codec, so the codec adds ${(truePeak - source).toFixed(1)} dB.`
    if (failed) return adds + failed
    return held
        ? `${adds} At most ${MOST} dB is taken from a sound for that. Lower its peaks.`
        : `${adds} To take that from the sound, give --audio-peak ${limit}, or "target": { "peak": ${limit} } in the mix of the film.json of a narrated film.`
}
