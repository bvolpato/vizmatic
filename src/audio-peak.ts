import { spawn } from 'child_process'

/** The highest true peak of the sound of a film after its codec, in dBFS. A player that decodes it has room for what its own filters add. */
export const AUDIO_PEAK = -1.5
/** A meter shows one decimal, so a figure that is nearer to the limit than this is on it. */
const NEAR = 0.05
/** What a codec adds to a sound that is under the limit is some tenths. When it adds more, less sound is not the answer. */
const MOST = 1
const TRIES = 3

/** What a meter says of the sound of a movie, after its codec. */
export interface MovieSound {
    /** The true peak after the codec, in dBFS. */
    truePeak: number
    /** The highest true peak that it may have. */
    limit: number
    /** The decibels that were taken from all of the sound, so that its peaks stay under the limit after the codec. */
    lowered?: number
    /** The true peak of the sound before the codec, when the movie is over the limit. */
    source?: number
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
 * Hold the true peak of an encoded sound at its limit. `measure` is the true peak of the movie, `source` that of the sound
 * before the codec, and `encode` makes the movie again with that many decibels less sound, and measures it. A sound that is
 * over the limit before the codec is as its author made it, and stays.
 */
export async function holdTruePeak(limit: number, measure: () => Promise<number | undefined>, source: () => Promise<number | undefined>, encode?: (lower: number) => Promise<number | undefined>): Promise<MovieSound | undefined> {
    const first = await measure()
    if (first === undefined) return undefined
    const found: MovieSound = { truePeak: first, limit }
    if (first <= limit + NEAR) return found
    const before = await source()
    if (before !== undefined) found.source = before
    if (!encode || before === undefined || before > limit + NEAR || first - limit > MOST) return found
    let lower = 0, peak = first
    for (let turn = 0; turn < TRIES && peak > limit + NEAR; turn++) {
        lower = Math.round((lower + peak - limit + NEAR) * 100) / 100
        if (lower > MOST) return found
        const made = await encode(lower)
        if (made === undefined) return found
        peak = made
    }
    return { ...found, truePeak: peak, lowered: lower }
}

/** One line for the sound of a movie: that its peak is right, what was done for it, or what to do. */
export function soundLine(sound: MovieSound, audioPath: string): string {
    const db = (value: number) => `${value === -Infinity ? '-inf' : value.toFixed(1)} dBFS`
    const { truePeak, limit, lowered, source } = sound
    if (lowered !== undefined) {
        const done = truePeak <= limit + NEAR ? '' : `, and ${(truePeak - limit).toFixed(1)} dB are left`
        return `sound: true peak ${db(truePeak)} after the codec (limit ${limit}). The codec raised the peaks of ${audioPath}, so the sound was encoded again ${lowered.toFixed(2)} dB lower${done}. The picture was not encoded again.`
    }
    if (truePeak <= limit + NEAR) return `sound: true peak ${db(truePeak)} after the codec (limit ${limit})`
    const over = `sound: true peak ${db(truePeak)} after the codec, ${(truePeak - limit).toFixed(1)} dB over the limit of ${limit}.`
    if (source === undefined) return `${over} Give a sound with lower peaks.`
    return source > limit + NEAR
        ? `${over} ${audioPath} has ${db(source)} before the codec: lower its peaks by ${(source - limit + NEAR).toFixed(1)} dB, or allow them with --audio-peak.`
        : `${over} ${audioPath} has ${db(source)} before the codec, so the codec adds ${(truePeak - source).toFixed(1)} dB. Check the encoder of this FFmpeg, or lower the peaks of the sound.`
}
