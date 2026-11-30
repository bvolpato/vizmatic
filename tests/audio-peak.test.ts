import { describe, expect, it } from 'vitest'
import { holdTruePeak, soundLine } from '../src/audio-peak'
import { parseFilmArgs } from '../src/film-cli'

/** A sound with a peak, and a codec that adds to it, less each time that the sound is lower. */
async function hold(source: number | undefined, after: number | undefined, adds = 0, limit = -1.5, encoder = true) {
    const lowered: number[] = []
    const sound = await holdTruePeak(limit, async () => after, async () => source, encoder ? async (lower) => {
        lowered.push(lower)
        return Math.round((after! + adds - lower) * 10) / 10
    } : undefined)
    return { sound, lowered }
}

describe('the true peak of an encoded sound', () => {
    it('lowers a sound by what the codec adds, again when that was not enough, and never by more than a decibel', async () => {
        expect(await hold(-1.6, -1.5)).toEqual({ sound: { truePeak: -1.5, limit: -1.5 }, lowered: [] })
        expect(await hold(-1.6, -1.2)).toEqual({ sound: { truePeak: -1.5, limit: -1.5, source: -1.6, lowered: 0.35 }, lowered: [0.35] })
        // The codec adds some more to the lower sound.
        expect(await hold(-1.6, -1.2, 0.2)).toEqual({ sound: { truePeak: -1.6, limit: -1.5, source: -1.6, lowered: 0.6 }, lowered: [0.35, 0.6] })
        // What a decibel does not mend is a fault of the codec, and the sound stays.
        expect(await hold(-1.6, 0.5)).toEqual({ sound: { truePeak: 0.5, limit: -1.5, source: -1.6 }, lowered: [] })
    })

    it('leaves a sound that is over the limit by itself, one that it cannot measure, and one that it cannot encode again', async () => {
        expect(await hold(-0.3, -0.1)).toEqual({ sound: { truePeak: -0.1, limit: -1.5, source: -0.3 }, lowered: [] })
        expect(await hold(undefined, -0.1)).toEqual({ sound: { truePeak: -0.1, limit: -1.5 }, lowered: [] })
        expect(await hold(-1.6, undefined)).toEqual({ sound: undefined, lowered: [] })
        expect(await hold(-1.6, -1.2, 0, -1.5, false)).toEqual({ sound: { truePeak: -1.2, limit: -1.5, source: -1.6 }, lowered: [] })
    })

    it('says in one line what was measured, what was done, or what to do', () => {
        expect(soundLine({ truePeak: -1.6, limit: -1.5 }, 'a.wav')).toBe('sound: true peak -1.6 dBFS after the codec (limit -1.5)')
        expect(soundLine({ truePeak: -Infinity, limit: -1.5 }, 'a.wav')).toBe('sound: true peak -inf dBFS after the codec (limit -1.5)')
        expect(soundLine({ truePeak: -1.6, limit: -1.5, source: -1.6, lowered: 0.35 }, 'a.wav')).toBe('sound: true peak -1.6 dBFS after the codec (limit -1.5). The codec raised the peaks of a.wav, so the sound was encoded again 0.35 dB lower. The picture was not encoded again.')
        expect(soundLine({ truePeak: -0.1, limit: -1.5, source: -0.3 }, 'a.wav')).toBe('sound: true peak -0.1 dBFS after the codec, 1.4 dB over the limit of -1.5. a.wav has -0.3 dBFS before the codec: lower its peaks by 1.3 dB, or allow them with --audio-peak.')
        expect(soundLine({ truePeak: 0.5, limit: -1.5, source: -1.6 }, 'a.wav')).toContain('so the codec adds 2.1 dB. Check the encoder of this FFmpeg')
    })

    it('takes the limit of a film from its command', () => {
        expect(parseFilmArgs(['a.ts', '--audio', 'a.wav', '--audio-peak', '-2']).audioPeak).toBe(-2)
        expect(parseFilmArgs(['a.ts']).audioPeak).toBeUndefined()
        for (const wrong of ['1', 'loud', '-30']) expect(() => parseFilmArgs(['a.ts', '--audio-peak', wrong])).toThrow(`--audio-peak is the highest true peak of the sound in dBFS, from -20 to 0, such as -1.5, but received ${wrong}`)
    })
})
