import { describe, expect, it } from 'vitest'
import { lowerForPeak, soundLine, type MovieSound } from '../src/audio-peak'
import { parseFilmArgs } from '../src/film-cli'

/** A sound with a peak, and a codec that adds to it, and more to each lower sound. Returns the decibels to take, and each try. */
async function lower(source: number | undefined, after: number | undefined, adds = 0, limit = -1.5) {
    const tried: number[] = []
    const taken = await lowerForPeak(limit, async (by) => {
        tried.push(by)
        return after === undefined ? undefined : Math.round((after + (tried.length > 1 ? adds : 0) - by) * 10) / 10
    }, async () => source)
    return { taken, tried }
}

describe('the true peak of an encoded sound', () => {
    it('takes from a sound what the codec adds, again when that was not enough, and never more than half a decibel', async () => {
        expect(await lower(-1.6, -1.5)).toEqual({ taken: 0, tried: [0] })
        expect(await lower(-1.6, -1.2)).toEqual({ taken: 0.35, tried: [0, 0.35] })
        // The codec adds some more to the lower sound.
        expect(await lower(-1.6, -1.4, 0.2)).toEqual({ taken: 0.4, tried: [0, 0.15, 0.4] })
        // A film must stay within half a LU of its loudness, so a codec that adds more than that changes nothing.
        expect(await lower(-1.6, -1.0)).toEqual({ taken: 0, tried: [0] })
    })

    it('leaves a sound that is over the limit by itself, and one that it cannot measure', async () => {
        expect(await lower(-0.3, -0.1)).toEqual({ taken: 0, tried: [0] })
        expect(await lower(-1.4, -1.3)).toEqual({ taken: 0, tried: [0] })
        expect(await lower(undefined, -1.2)).toEqual({ taken: 0, tried: [0] })
        expect(await lower(-1.6, undefined)).toEqual({ taken: 0, tried: [0] })
    })

    it('says in one line what was measured, what was done, or what to do', () => {
        const line = (sound: MovieSound, held = true) => soundLine(sound, 'a.wav', held)
        expect(line({ truePeak: -1.6, limit: -1.5 })).toBe('sound: true peak -1.6 dBFS after the codec, limit -1.5')
        expect(line({ truePeak: -Infinity, limit: -1.5 })).toBe('sound: true peak -inf dBFS after the codec, limit -1.5')
        expect(line({ truePeak: -1.6, limit: -1.5, lowered: 0.35 })).toBe('sound: true peak -1.6 dBFS after the codec, limit -1.5. The codec raises the peaks of a.wav, so its sound is 0.35 dB lower in the movie.')
        expect(line({ truePeak: -0.1, limit: -1.5, source: -0.3 })).toBe('sound: true peak -0.1 dBFS after the codec, 1.4 dB over the limit of -1.5. a.wav has -0.3 dBFS before the codec: lower its peaks by 1.3 dB, or allow them with --audio-peak.')
        // Nobody asked for a limit: the sound stays, and the line says how to ask.
        expect(line({ truePeak: -1.2, limit: -1.5, source: -1.6 }, false)).toBe('sound: true peak -1.2 dBFS after the codec, 0.3 dB over the limit of -1.5. a.wav has -1.6 dBFS before the codec, so the codec adds 0.4 dB. To take that from the sound, give --audio-peak -1.5, or "target": { "peak": -1.5 } in the mix of the film.json of a narrated film.')
        expect(line({ truePeak: 0.5, limit: -1.5, source: -1.6 })).toContain('so the codec adds 2.1 dB. At most 0.5 dB is taken from a sound for that. Lower its peaks.')
        expect(line({ truePeak: -1.2, limit: -1.5, source: -1.6, problem: 'No space left on device' })).toContain('so the codec adds 0.4 dB. The sound could not be encoded lower, so the movie has it as it is: No space left on device')
    })

    it('takes the limit of a film from its command', () => {
        expect(parseFilmArgs(['a.ts', '--audio', 'a.wav', '--audio-peak', '-2']).audioPeak).toBe(-2)
        expect(parseFilmArgs(['a.ts']).audioPeak).toBeUndefined()
        for (const wrong of ['1', 'loud', '-30']) expect(() => parseFilmArgs(['a.ts', '--audio-peak', wrong])).toThrow(`--audio-peak is the highest true peak of the sound in dBFS, from -20 to 0, such as -1.5, but received ${wrong}`)
    })
})
