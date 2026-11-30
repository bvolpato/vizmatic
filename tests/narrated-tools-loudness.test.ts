import { spawnSync } from 'child_process'
import { mkdir, readFile, symlink, writeFile } from 'fs/promises'
import { join, resolve } from 'path'
import { describe, expect, it } from 'vitest'
import { measureTruePeak } from '../src/audio-peak'
import { aacOptions, soundThatACodecRaises } from './aac-fixture'
import { audio, built, ffmpeg, filmFolder, narratedMix, ready, SCRIPT, TIMING, tool, twoTakes, word } from './narrated-tools-support'

/** The loudness and the true peak of a WAV, as FFmpeg measures them. */
function measured(path: string) {
    const said = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
    const of = (name: RegExp) => Number(name.exec(said.slice(said.lastIndexOf('Summary')))![1])
    return { lufs: of(/I:\s+(-?[\d.]+) LUFS/), peak: of(/Peak:\s+(-?[\d.]+) dBFS/) }
}

interface Row { scene: string; voice: number; music: number | null; under: number | null; change: number; all: number; nearest: { beat: number; under: number } | null; effects: { loudness: number; at: number } | null; covered: { beat: number; all: number; change: number; louder: string }[] }
interface Report { sound: string; target: { under: (number | null)[]; loudness: number; peak: number }; loudness: number; peak: number; under: number | null; scenes: Row[]; advice: string[]; notes: string[] }

const row = (report: Report, scene: string) => report.scenes.find((one) => one.scene === scene)!

describe.skipIf(!ready)('narration tools: loudness', () => {
    it('measures as the standard says: known tones, both channels, and the two gates', () => {
        const heard = audio(`
import json, numpy as np, meter
t = lambda seconds: np.arange(round(seconds * 48000)) / 48000
tone = lambda level, seconds, hz=997.0: (10 ** (level / 20) * np.sin(2 * np.pi * hz * t(seconds))).astype(np.float32)
both = lambda x: np.stack([x, x], axis=1)
read = lambda x: meter.integrated(meter.power(x))
join = lambda *parts: both(np.concatenate(parts))
print(json.dumps({
    "stereo": read(both(tone(-23, 4))), "mono": read(tone(-23, 4)), "column": read(tone(-23, 4)[:, None]), "left": read(np.stack([tone(-23, 4), 0 * tone(-23, 4)], axis=1)),
    "bass": read(both(tone(-23, 4, 40.0))), "air": read(both(tone(-23, 4, 8000.0))),
    "gate": read(join(tone(-36, 10), tone(-23, 40), tone(-36, 10))), "pause": read(join(tone(-23, 4), tone(-90, 8), tone(-23, 4))), "silent": read(both(0 * tone(0, 2))),
    "short": read(both(tone(-23, 0.2))),
    "loudest": meter.loudest(meter.power(join(tone(-40, 3), tone(-20, 1), tone(-40, 3)))),
}))`) as Record<string, number> & { loudest: number[] }
        // A tone of about 1 kHz at -23 dBFS in both channels is -23 LUFS.
        expect(heard['stereo']).toBeCloseTo(-23, 1)
        // A track of one channel plays at both sides of a film. One side alone is 3 LU less.
        expect(heard['mono']).toBeCloseTo(-23, 1)
        expect(heard['column']).toBeCloseTo(-23, 1)
        expect(heard['left']! - heard['stereo']!).toBeCloseTo(-3.01, 1)
        // An ear hears less of the bass, and more of the air.
        expect(heard['bass']!).toBeLessThan(-26)
        expect(heard['air']! - heard['stereo']!).toBeCloseTo(3.3, 0)
        // What is 10 LU under the rest does not count, and neither does a pause. A silence has the floor of the meter.
        expect(Math.abs(heard['gate']! + 23)).toBeLessThan(0.1)
        expect(heard['pause']).toBeCloseTo(-23, 0)
        expect(heard['silent']).toBe(-70)
        expect(Math.abs(heard['short']! + 23)).toBeLessThan(0.3)
        expect(heard.loudest[0]).toBeCloseTo(-20, 1)
        expect(heard.loudest[1]).toBeGreaterThan(3.19)
        expect(heard.loudest[1]).toBeLessThan(3.81)
    }, 120_000)

    it('gives the loudness of FFmpeg for noise and for what has silence in it, and reads each true peak with one meter', async () => {
        const folder = await filmFolder()
        const signals = {
            pink: 'anoisesrc=color=pink:seed=3:amplitude=0.4:d=8:r=48000,pan=stereo|c0=c0|c1=0.5*c0',
            speech: 'anoisesrc=color=pink:seed=5:amplitude=0.6:d=10:r=48000,tremolo=f=0.3:d=0.95,highpass=f=200,pan=stereo|c0=c0|c1=c0',
            hot: 'anoisesrc=color=white:seed=9:amplitude=0.9:d=5:r=48000,lowpass=f=9000,pan=stereo|c0=c0|c1=-1*c0',
        }
        for (const [name, source] of Object.entries(signals)) {
            const wav = join(folder, `${name}.wav`)
            ffmpeg('-f', 'lavfi', '-i', source, '-c:a', 'pcm_s24le', wav)
            const ours = audio('import json, sys, meter, soundfile as sf\nprint(json.dumps(meter.integrated(meter.power(sf.read(sys.argv[1], dtype="float32")[0]))))', [wav]) as number
            // FFmpeg shows one decimal.
            expect(Math.abs(ours - measured(wav).lufs), name).toBeLessThan(0.11)
        }
        // A steady bass at -1.5 dBFS has a true peak of -1.5 dBFS over its whole length, whatever its phase. A tone at a quarter of
        // the rate has its peak between two samples, 3 dB over each of them.
        const peaks = audio(`
import json, sys, numpy as np, soundfile as sf, film
root, t = sys.argv[1], np.arange(5 * 48000) / 48000
edge = np.minimum(1, np.minimum(t, 5 - t) * 10)
def peak(name, x):
    sf.write(f"{root}/{name}.wav", np.stack([x, x], axis=1).astype(np.float32), 48000, subtype="FLOAT")
    return film.true_peak(f"{root}/{name}.wav")
print(json.dumps([peak("bass", 10 ** (-1.5 / 20) * np.cos(2 * np.pi * 55 * t) * edge), peak("between", np.sin(2 * np.pi * 12000 * t + np.pi / 4) * edge), str(peak("silent", 0 * t))]))`, [folder]) as [number, number, string]
        expect(peaks).toEqual([-1.5, expect.closeTo(0, 1), '-inf'])
        // The build reads it with the same filter, so the two say the same of one sound.
        for (const name of ['bass', 'pink', 'hot']) expect(audio('import json, sys, film\nprint(json.dumps(film.true_peak(sys.argv[1])))', [join(folder, `${name}.wav`)])).toBe(await measureTruePeak('ffmpeg', ['-i', join(folder, `${name}.wav`)]))
    }, 120_000)

    /** A film of two scenes of 10 and 12 seconds, whose words are all of their beats. */
    const beat = (seconds: number, hold = 0.5) => ({ say: 'Will it run?', text: 'Will it run?', wav: 'a.wav', duration: seconds, hold, words: [word('Will', 0), { text: 'it', start: 0.2, end: seconds / 2 }, { text: 'run', start: seconds / 2, end: seconds }] })
    const long = { ...TIMING, scenes: [{ ...TIMING.scenes[0]!, beats: [beat(5), beat(5)] }, { ...TIMING.scenes[1]!, beats: [beat(4), beat(8)] }] }
    const longScript = { ...SCRIPT, scenes: SCRIPT.scenes.map((scene, at) => ({ ...scene, beats: long.scenes[at]!.beats.map(({ say, hold }) => ({ say, hold })) })) }

    /** The stems of a film with a known level in each beat: noise with the loudness of a voice, and noise that is so many LU under it. */
    async function stems(levels: (number | null)[], more: { mix?: object; blow?: number; bed?: number; gain?: number; timing?: object; script?: object } = {}): Promise<string> {
        const folder = await filmFolder()
        await twoTakes(folder, { output: 'Tiny-Film', mix: { loudness: -20, music: { wav: 'assets/score.wav', level: -8 }, ...more.mix } })
        await writeFile(join(folder, 'timing.json'), JSON.stringify(more.timing ?? long))
        await writeFile(join(folder, 'script.json'), JSON.stringify(more.script ?? longScript))
        audio(`
import json, sys, numpy as np, soundfile as sf, film, meter
from pathlib import Path
root, levels, blow, gain, bed = Path(sys.argv[1]), *json.loads(sys.argv[2])
line = film.place(json.loads((root / "timing.json").read_text()))
n = int(line.total * 48000)
rng = np.random.default_rng(3)
noise = lambda: (lambda x: x * 10 ** ((-20 - meter.integrated(meter.power(x))) / 20))(rng.normal(size=(n, 2)).astype(np.float32) * 0.05)
voice, music, effects = noise(), noise(), np.zeros((n, 2), dtype=np.float32)
voice = np.repeat(voice[:, :1], 2, axis=1)
voice *= 10 ** ((-20 - meter.integrated(meter.power(voice))) / 20)
where = np.zeros(n, dtype=bool)
for beat, level in zip(line.beats, levels):
    a, b = int(beat.start * 48000), int(beat.voice_end * 48000)
    where[a:b] = True
    music[a:b] *= 0 if level is None else 10 ** (-level / 20)
voice[~where] = 0
if blow:
    effects[int(blow * 48000):int(blow * 48000) + 24000] = 0.2 * noise()[:24000] / 0.2 * 2
if bed is not None:
    # A bed of rain under the last beat, so many LU under the voice.
    a, b = int(line.beats[-1].start * 48000), int(line.beats[-1].voice_end * 48000)
    effects[a:b] += noise()[a:b] * 10 ** (-bed / 20)
(root / "stills").mkdir(exist_ok=True)
# A voice with no polish has one channel in its file.
sf.write(root / "stills/voice-only.wav", voice[:, 0], 48000, subtype="PCM_24")
sf.write(root / "stills/bed-only.wav", music, 48000, subtype="PCM_24")
if blow or bed is not None:
    sf.write(root / "stills/effects-only.wav", effects, 48000, subtype="PCM_24")
sf.write(root / "narration.wav", (voice + music + effects) * 10 ** (gain / 20), 48000, subtype="PCM_24")
print("null")`, [folder, JSON.stringify([levels, more.blow ?? 0, more.gain ?? 0, more.bed ?? null])])
        return folder
    }
    const read = (folder: string, ...args: string[]) => {
        const result = tool('loudness', folder, ...args, '--json')
        return { status: result.status, said: result.said, report: JSON.parse(result.stdout || 'null') as Report }
    }

    it('finds a known difference in LU in each scene, the nearest beat, and the loudest effect, with the worst scene first', async () => {
        const { status, said, report } = read(await stems([10, 10, 14, 13], { blow: 3 }))
        expect(status).toBe(1)
        expect(report.scenes.map((one) => one.scene)).toEqual(['close', 'hook'])
        expect(row(report, 'hook').under).toBeCloseTo(10, 1)
        expect(row(report, 'hook').change).toBe(0)
        expect(row(report, 'close').under).toBeGreaterThan(13)
        expect(row(report, 'close').under).toBeLessThan(14)
        expect(row(report, 'close').change).toBeCloseTo(row(report, 'close').under! - 12, 5)
        expect(row(report, 'close').nearest).toEqual({ beat: 1, under: expect.closeTo(13, 1) })
        // The voice is at -20 LUFS in both channels, though its file has one. The music is as far under it as the table says.
        expect(row(report, 'hook').voice).toBeCloseTo(-20, 0)
        expect(row(report, 'hook').voice - row(report, 'hook').music!).toBeCloseTo(10, 1)
        expect(row(report, 'hook').effects!.at).toBeGreaterThan(3.19)
        expect(row(report, 'hook').effects!.at).toBeLessThan(3.31)
        expect(row(report, 'hook').effects!.loudness).toBeCloseTo(-14, 0)
        expect(row(report, 'close').effects).toBeNull()
        // One scene is too far and the other has room, so one level is enough. The number is the smallest one that is enough.
        expect(said.at(-1)).toMatch(/1 of 2 scenes are outside: close 1\.[0-9] LU too far\. Raise mix\.music\.level by (1\.[0-9]), to -6\.[0-9]: then each scene is inside\./)
    }, 120_000)

    it('measures the words of a beat, and not the silence of its take', async () => {
        // The last word of each beat is at its end. The music is loud in the middle, where the voice says nothing.
        const quiet = (one: typeof long.scenes[0]['beats'][0]) => ({ ...one, words: [word('Will', 0), { text: 'it', start: 0.2, end: 0.4 * one.duration }, { text: 'run', start: 0.8 * one.duration, end: one.duration }] })
        const timing = { ...long, scenes: long.scenes.map((scene) => ({ ...scene, beats: scene.beats.map(quiet) })) }
        const folder = await stems([10, 10, 10, 10], { timing })
        audio(`
import json, sys, soundfile as sf, film
from pathlib import Path
root = Path(sys.argv[1])
line = film.place(json.loads((root / "timing.json").read_text()))
for name in ("voice", "bed"):
    x, rate = sf.read(root / f"stills/{name}-only.wav")
    for beat in line.beats:
        x[int((beat.start + 0.42 * beat.take["duration"]) * rate):int((beat.start + 0.78 * beat.take["duration"]) * rate)] *= 0 if name == "voice" else 4
    sf.write(root / f"stills/{name}-only.wav", x, rate, subtype="PCM_24")
print("null")`, [folder])
        const { report } = read(folder)
        for (const one of report.scenes) expect(one.under).toBeCloseTo(10, 0)
    }, 120_000)

    it('holds all that plays under the words of a beat off the voice, and says what is the louder part of it', async () => {
        // Each scene is inside. The last beat has a bed under it that is nearly as loud as the voice.
        const { status, said, report } = read(await stems([10, 10, 10, 10], { bed: 1.5 }))
        expect(status).toBe(1)
        expect(report.scenes.map((one) => one.change)).toEqual([0, 0])
        expect(row(report, 'close').covered).toEqual([{ beat: 1, all: expect.closeTo(0.9, 0), change: expect.any(Number), louder: 'effects' }])
        expect(row(report, 'close').covered[0]!.change).toBeCloseTo(row(report, 'close').covered[0]!.all - 3, 1)
        expect(row(report, 'close').all).toBeLessThan(row(report, 'close').under!)
        expect(said.at(-1)).toMatch(/All that plays under the words of a beat together must be 3 LU or more under the voice: the effects are too near in close\/1 by 2\.\d LU \(lower the "level" of the effects there/)
        // The music alone does it too, when its scene is inside by the rest of it.
        const music = read(await stems([30, 1, 10, 10], { mix: { target: { under: [3.5, 40] }, music: { wav: 'assets/score.wav', level: -8 } } }))
        expect(row(music.report, 'hook').covered).toEqual([])
        const near = read(await stems([30, 1, 10, 10], { mix: { target: { under: [8, 40] }, music: { wav: 'assets/score.wav', level: -8 } } }))
        expect(row(near.report, 'hook').covered).toEqual([{ beat: 1, all: expect.closeTo(1, 0), change: expect.closeTo(-2, 0), louder: 'music' }])
        expect(near.said.at(-1)).toMatch(/: the music is too near in hook\/1 by 2\.\d LU \(lower the score there/)
        // A word under a blow is short, and the blow is there on purpose. Only more than the voice covers it.
        const short = { ...long, scenes: [long.scenes[0]!, { ...long.scenes[1]!, beats: [long.scenes[1]!.beats[0]!, { ...beat(0.9), hold: 7.6 }] }] }
        const shortScript = { ...longScript, scenes: SCRIPT.scenes.map((scene, at) => ({ ...scene, beats: short.scenes[at]!.beats.map(({ say, hold }) => ({ say, hold })) })) }
        expect(row(read(await stems([10, 10, 10, 1.5], { timing: short, script: shortScript })).report, 'close').covered).toEqual([])
        expect(row(read(await stems([10, 10, 10, -1.5], { timing: short, script: shortScript })).report, 'close').covered).toEqual([expect.objectContaining({ beat: 1, all: expect.closeTo(-1.5, 0) })])
    }, 240_000)

    it('gives a blow the gain that the limiter left it, and not the gain of its scene', async () => {
        const folder = await stems([10, 10, 10, 10], { blow: 3 })
        const loud = row(read(folder).report, 'hook').effects!.loudness
        audio(`
import sys, soundfile as sf
x, rate = sf.read(sys.argv[1] + "/narration.wav")
x[int(2.9 * rate):int(3.6 * rate)] *= 0.5
sf.write(sys.argv[1] + "/narration.wav", x, rate, subtype="PCM_24")
print("null")`, [folder])
        expect(row(read(folder).report, 'hook').effects!.loudness - loud).toBeCloseTo(-6, 0)
    }, 120_000)

    it('leaves out a rest of the music, has no opinion on a scene with no music, and is as loud as the film is', async () => {
        const loud = read(await stems([null, 10, null, null], { gain: 6, mix: { loudness: -14 } }))
        // A beat with no music is a rest. It does not make the music of its scene quiet.
        expect(row(loud.report, 'hook').under).toBeCloseTo(10, 0)
        expect(row(loud.report, 'hook').nearest!.beat).toBe(1)
        expect(row(loud.report, 'close')).toMatchObject({ music: null, under: null, change: 0, nearest: null })
        // The loudness pass gave 6 dB to all of it.
        expect(row(loud.report, 'hook').voice).toBeCloseTo(-14, 0)
        expect(loud.report.loudness).toBeCloseTo(-14, 0)
        expect(loud.status, loud.said.join()).toBe(0)
        expect(loud.said).toEqual(['loudness: narration.wav is inside the target, and so is each of its 2 scenes.'])
    }, 120_000)

    it('says what to change: the level, the sections of a plan, the loudness and the peak, each by how much', async () => {
        // Both scenes are outside, at the two sides: no level is right for both.
        const apart = await stems([5, 5, 16, 16])
        expect(read(apart).said.at(-1)).toMatch(/hook 3\.0 LU too near, close 4\.0 LU too far\. No one level brings all of them inside\. Give "level": "auto" in mix\.music, or change the score there\./)
        // Both are too near: the level falls until the nearest one is inside.
        const near = read(await stems([5, 5, 6.5, 6.5]))
        expect(near.said.at(-1)).toMatch(/Lower mix\.music\.level by 3\.[0-2], to -11\.[0-2]: then each scene is inside\./)
        // A level stays at 0 or less, so more music than that comes from the room that it makes.
        const far = read(await stems([16, 16, 16, 16], { mix: { music: { wav: 'assets/score.wav', level: -2 } } }))
        expect(far.said.at(-1)).toMatch(/Raise mix\.music\.level to 0, and lower mix\.music\.duck or mix\.music\.carve, until the music is 4\.[0-2] LU louder\./)
        // A target of the film takes the place of the default.
        expect(read(await stems([5, 5, 6.5, 6.5], { mix: { loudness: -19, target: { under: [4, 7] } } })).status).toBe(0)
        const quiet = read(await stems([10, 10, 10, 10], { mix: { loudness: -14 } }))
        expect(quiet.said.at(-1)).toMatch(/The film is at -19\.\d LUFS, 5\.\d LU under the target of -14\. Change mix\.loudness by \+5\.\d, to -8\.\d\./)
        const high = read(await stems([10, 10, 10, 10], { mix: { loudness: -18, target: { peak: -9 } }, gain: 2 }))
        expect(high.said.at(-1)).toMatch(/The true peak is -[\d.]+ dBFS, [\d.]+ dB over the target of -9\. Lower mix\.loudness by [\d.]+\.$/)
        // A mix whose peaks are at the limit cannot be louder, and the effect that is the loudest is named.
        const full = await stems([10, 10, 10, 10], { mix: { loudness: -14 }, blow: 3 })
        const at = Math.ceil(read(full).report.peak * 10) / 10
        await writeFile(join(full, 'film.json'), JSON.stringify({ mix: { loudness: -14, target: { peak: at }, music: { wav: 'assets/score.wav', level: -8 } } }))
        expect(read(full).said.at(-1)).toMatch(/under the target of -14: its peaks leave no room for more\. Lower the effect at 3\.\d s, or add "polish": true/)
        const loose = read(await stems([10, 10, 10, 10], { mix: { loudness: -11 }, gain: 9 }))
        expect(loose.said.at(-1)).toContain('Give "target": { "peak": -1.5 } in the mix of film.json: then the mix and the build hold it.')
        // A film that names no loudness is measured against the one that it is made at.
        const none = read(await stems([10, 10, 10, 10], { mix: { loudness: undefined }, gain: 4 }))
        expect(none.report.target.loudness).toBe(-16)
        expect(none.status, none.said.join()).toBe(0)
    }, 240_000)

    it('rejects a target that cannot be, with what to give', async () => {
        const folder = await filmFolder()
        await twoTakes(folder)
        const invalid: [object, string][] = [
            [{ target: 8 }, 'mix.target: 8 is not an object. Give { "under": [8, 12], "loudness": -14, "peak": -1.5 }'],
            [{ target: { under: 10 } }, 'mix.target.under: 10 is not a range'],
            [{ target: { under: [12, 8] } }, 'mix.target.under: [12, 8] is not a range. Give how far the music may be under the voice in LU'],
            [{ target: { under: [8, 8.5] } }, '1 or more apart'],
            [{ target: { loudness: 14 } }, 'mix.target.loudness: 14 is not a loudness'],
            [{ target: { peak: 1.5 } }, 'mix.target.peak: 1.5 is not a true peak. Give dBFS from -9 to -0.1'],
            [{ target: { music: 10 } }, 'mix.target.music: unknown key. The keys are: loudness, peak, under'],
            [{ music: { wav: 'assets/a.wav', level: 'loud' } }, '"loud" is not a level. Give decibels under the voice, 0 or less, such as -13, or "auto"'],
        ]
        for (const [mix, message] of invalid) {
            await writeFile(join(folder, 'film.json'), JSON.stringify({ mix }))
            const result = tool('mix', folder)
            expect(result.status, message).not.toBe(0)
            expect(result.said.join('\n')).toContain(message)
        }
    }, 180_000)

    it('mixes, and the advice of the report is enough', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.1*sin(2*PI*800*t)*if(lt(t\\,3.5)\\,0.8\\,1)|0.1*sin(2*PI*810*t):s=48000:d=8.5', join(folder, 'assets', 'score.wav'))
        const mix = async (music: object) => {
            await twoTakes(folder, { mix: { loudness: -18, music: { wav: 'assets/score.wav', carve: 3, ...music }, effects: [] } })
            const result = tool('mix', folder, '--json')
            expect(result.status, result.stderr).toBe(0)
            return { report: JSON.parse(result.stdout) as Report, said: result.said.at(-1)! }
        }
        const near = await mix({ level: -4 })
        const lower = /Lower mix\.music\.level by [\d.]+, to (-[\d.]+): then each scene is inside\./.exec(near.said)
        expect(lower, near.said).not.toBeNull()
        const right = await mix({ level: Number(lower![1]) })
        expect(right.report.scenes.map((one) => one.change)).toEqual([0, 0])
        expect(right.said).toContain('Next: vizmatic narrated check')
        // What --json prints is what the step that mixes nothing reads from the files.
        const again = read(folder).report
        expect(again.loudness).toBeCloseTo(right.report.loudness, 1)
        for (const one of right.report.scenes) expect(row(again, one.scene).under!).toBeCloseTo(one.under!, 1)
        // The level that the mix finds is inside too, and it is one level when the scenes are near to each other.
        const auto = await mix({ level: 'auto' })
        expect(auto.report.scenes.map((one) => one.change)).toEqual([0, 0])
        expect(narratedMix(folder).stdout).toMatch(/music level -\d+\.\d, for all scenes/)
        // A change of the target is a new mix only where the mix follows it.
        const current = async (music: object, target?: object) => {
            await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { loudness: -18, music: { wav: 'assets/score.wav', carve: 3, ...music }, effects: [], ...(target ? { target } : {}) } }))
            return (JSON.parse(audio('import json, sys, film\nfrom pathlib import Path\nprint(json.dumps(json.dumps(film.mix_state(film.open_film(Path(sys.argv[1]), "mix"))[0])))', [folder]) as string)) as boolean
        }
        expect(await current({ level: 'auto' })).toBe(true)
        expect(await current({ level: 'auto' }, { under: [4, 6] })).toBe(false)
        await mix({ level: -9 })
        expect(await current({ level: -9 }, { under: [4, 6] })).toBe(true)
        expect(await current({ level: -9 }, { peak: -3 })).toBe(false)
    }, 240_000)

    it('moves the fader of a score one time at a change of scene, slowly, and no more than a scene needs', () => {
        const heard = audio(`
import json, numpy as np, fader, loudness, meter
rng = np.random.default_rng(1)
def film(levels, seconds=24.0, swell=None):
    n = int(seconds * len(levels) * 48000)
    voice, music = [rng.exponential(size=n).astype(np.float32) * 1e-3 for _ in range(2)]
    scenes = []
    for k, level in enumerate(levels):
        a, b = k * seconds, (k + 1) * seconds - 1.0
        music[int(a * 48000):int((a + seconds) * 48000)] *= 0 if level is None else 10 ** (-level / 10)
        # The words are in the first half of a scene, and a swell is in its second half.
        scenes.append(fader.Scene(a, b, np.arange(int(a * 48000), int((a + seconds / 2 if swell else b) * 48000))))
    for k, db in (swell or {}).items():
        music[int(((k + 0.6) * seconds) * 48000):int(((k + 0.6) * seconds + 4) * 48000)] *= 10 ** (db / 10)
    ride = fader.ride(voice, music, scenes, (8.0, 12.0), loudness.under)
    place = ride.gain[::480] - ride.level
    inside = [float(np.ptp(ride.gain[int((scene.start + 8) * 48000):int((scene.end - 8) * 48000)])) for scene in scenes if scene.end - scene.start > 17]
    # When each move is half done.
    middles = []
    for scene in scenes[:-1]:
        part = place[int((scene.start + seconds / 2) * 100):int((scene.start + 1.5 * seconds) * 100)]
        if abs(part[-1] - part[0]) > 0.5:
            done = (part - part[0]) / (part[-1] - part[0])
            middles.append(float(scene.start + seconds / 2 + np.argmax(done >= 0.5) / 100 - scene.start - seconds))
    moments = fader.Moments(music, scenes)
    return {"level": ride.level, "moves": ride.moves, "under": ride.under, "speed": float(np.abs(np.diff(ride.gain[::480])).max() * 100), "inside": max(inside, default=0.0), "middles": middles,
            "gain": [float(ride.gain[int((scene.start + scene.end) / 2 * 48000)]) for scene in scenes], "kept": ride.kept, "held": ride.held,
            "before": int(np.argmax(moments.loudest(np.zeros(len(place)))[0])), "after": int(np.argmax(moments.loudest(place)[0]))}
print(json.dumps({"level": film([15.0, 15.0, 15.0]), "apart": film([6.0, 10.0, 15.0]), "rest": film([10.0, None, 14.5]), "far": film([0.0, 10.0, 25.0]), "short": film([6.0, 15.0, 6.0, 15.0], 5.0), "none": film([None, None]),
                  "quiet": film([10.0, 10.0, 16.0, 10.0, 10.0]), "groups": film([10.0, 10.0, 20.0, 20.0, 20.0]), "silent": film([10.0, 10.0, 25.0, 25.0, 10.0]),
                  "down": film([14.0, 10.0, 5.0, 13.0], swell={1: 4.0, 2: 0.0}), "up": film([10.0, 10.0, 15.0], swell={1: 4.0, 2: 8.0}), "even": film([10.0, 10.0, 10.0])}))`) as Record<string, { level: number; moves: number[]; under: (number | null)[]; speed: number; inside: number; middles: number[]; gain: number[]; kept: number | null; held: boolean; before: number; after: number }>
        const of = (name: string) => heard[name]!
        // Scenes that are near to each other have one level, in the middle of the target.
        expect(of('level').moves.map((move) => Math.abs(move))).toEqual([0, 0, 0])
        expect(of('level').level).toBeCloseTo(5, 0)
        // Scenes that are 9 LU apart are brought inside, with a fader that is slow and that stays where it is inside a scene.
        for (const under of of('apart').under) {
            expect(under).toBeGreaterThan(7.94)
            expect(under).toBeLessThan(12.06)
        }
        expect(of('apart').gain[2]! - of('apart').gain[0]!).toBeGreaterThan(4.5)
        expect(of('apart').speed).toBeLessThan(1.02)
        expect(of('apart').inside).toBeLessThan(0.1)
        // A move is half done in the pause between two scenes, which is the second before the next one.
        expect(of('apart').middles.length).toBeGreaterThan(0)
        for (const middle of of('apart').middles) expect(Math.abs(middle + 0.5)).toBeLessThan(0.1)
        // Two groups of scenes that are far from each other are both brought inside, also where most scenes are in one of them.
        for (const under of of('groups').under) {
            expect(under).toBeGreaterThan(7.94)
            expect(under).toBeLessThan(12.06)
        }
        // A scene with no music moves nothing, and is not lifted.
        expect(of('rest').under[1]).toBeNull()
        expect(Math.abs(of('rest').gain[1]! - of('rest').level)).toBeLessThan(3)
        // What is far outside moves by some decibels only, and the report says that it is outside.
        expect(Math.max(...of('far').moves.map((move) => Math.abs(move)))).toBeLessThan(6.001)
        expect(of('far').speed).toBeLessThan(1.02)
        // The moves at the two sides of a short scene do not add up to a fast one.
        expect(of('short').speed).toBeLessThan(1.3)
        expect(of('none')).toMatchObject({ level: 0, moves: [0, 0] })
        // One quiet scene gets a move of its own, and the scenes that are right stay, also when no move is enough for it.
        for (const name of ['quiet', 'silent']) for (const at of [0, 1, 4]) expect(Math.abs(of(name).gain[at]!), name).toBeLessThan(0.3)
        expect(of('quiet').under[2]).toBeLessThan(12.06)
        expect(of('silent').gain[2]).toBeLessThan(6.1)
        // The loudest moment of the score stays in its scene: where that scene must go down, and where another one must come up.
        for (const [name, at] of [['down', 2], ['up', 1]] as const) expect([name, of(name).before, of(name).after, of(name).kept, of(name).held]).toEqual([name, at, at, at, true])
        // The other scene gives way first, as far as its target allows, so the words of both are clear.
        for (const under of of('down').under) expect(under).toBeGreaterThan(7.9)
        for (const under of of('up').under.slice(0, 2)) expect(under).toBeGreaterThan(7.9)
        // A score that has no moment over the others has none to keep.
        expect(of('even').kept).toBeNull()
    }, 120_000)

    it('makes the mix at the loudness of the target, and holds its true peak there', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        // Bursts of white noise at a level where the limiter works hard: the filter after it leaves some tenths over its ceiling.
        ffmpeg('-f', 'lavfi', '-i', 'anoisesrc=color=white:seed=4:amplitude=0.5:d=8.5:r=48000', '-af', "volume='exp(-20*mod(t,0.25))':eval=frame,pan=stereo|c0=c0|c1=-1*c0", '-c:a', 'pcm_s24le', join(folder, 'assets', 'score.wav'))
        const run = async (target: object, more: object = {}) => {
            await twoTakes(folder, { mix: { target, music: { wav: 'assets/score.wav', level: 0, carve: 0 }, effects: [], ...more } })
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return { ...measured(join(folder, 'narration.wav')), said: result.said.at(-1)! }
        }
        // A film that does not name its peak keeps the limiter that it had, and is told how to hold it.
        const before = await run({}, { loudness: -9 })
        expect(before.peak).toBeGreaterThan(-1.41)
        expect(before.said).toContain('Give "target": { "peak": -1.5 } in the mix of film.json: then the mix and the build hold it.')
        const held = await run({ peak: -1.5 }, { loudness: -9 })
        expect(held.peak).toBeLessThan(-1.44)
        expect(held.peak).toBeGreaterThan(-1.9)
        expect(held.said).not.toContain('The true peak is')
        // The mix is made at the loudness of the target, or at its own when it has one.
        expect(Math.abs((await run({ loudness: -20 })).lufs + 20)).toBeLessThan(0.3)
        const own = await run({ loudness: -20 }, { loudness: -24 })
        expect(Math.abs(own.lufs + 24)).toBeLessThan(0.3)
        expect(own.said).toMatch(/4\.\d LU under the target of -20\. Change mix\.loudness from -24 to -20\./)
    }, 240_000)

    it('measures a movie after its codec, and its scenes only when it has the sound of the mix', async () => {
        const folder = await filmFolder()
        const movie = await built(folder, { output: 'Tiny-Film', mix: { seed: 3, loudness: -12 } })
        // The movie has a tone, and not the mix.
        const other = read(folder, '--movie')
        expect(other.report).toMatchObject({ sound: 'Tiny-Film.mp4', scenes: [], under: null })
        expect(other.report.notes[0]).toContain('Tiny-Film.mp4 does not have the sound of narration.wav, so its scenes are not measured. To put it in: vizmatic narrated resound')
        expect(tool('resound', folder).status).toBe(0)
        const right = read(folder, '--movie'), mix = read(folder)
        expect(right.report.notes).toEqual([])
        expect(Math.abs(right.report.loudness - measured(movie).lufs)).toBeLessThan(0.11)
        expect(right.report.peak).toBe(measured(movie).peak)
        expect(right.report.scenes.length).toBe(2)
        for (const one of mix.report.scenes) expect(Math.abs(row(right.report, one.scene).voice - one.voice)).toBeLessThan(0.3)
        // A movie that is over its target after the codec fails, and names the step that encodes the sound again.
        await writeFile(join(folder, 'film.json'), JSON.stringify({ output: 'Tiny-Film', mix: { seed: 3, loudness: -12, target: { peak: -9 } } }))
        const over = tool('loudness', folder, movie)
        expect(over.status).toBe(1)
        expect(over.said.at(-1)).toMatch(/dB over the target of -9, after the codec\. Put the sound in again: vizmatic narrated resound .*If it is still over, lower mix\.loudness by [\d.]+\.$/)
        expect(over.stdout).toContain('note: the sound that is there is not the mix of now')
        // Without a mix there is nothing to measure.
        const empty = await filmFolder()
        await twoTakes(empty)
        expect(tool('loudness', empty).said).toEqual([`loudness: narration.wav is missing. Run the mix step first: vizmatic narrated mix ${empty}`])
        await writeFile(join(empty, 'narration.wav'), await readFile(join(folder, 'narration.wav')))
        expect(tool('loudness', empty).said).toEqual([`loudness: stills/voice-only.wav is missing. Run the mix step first, which writes it: vizmatic narrated mix ${empty}`])
    }, 240_000)

    it('takes from a sound what the codec adds to its peaks, and nothing that is not the codec', () => {
        const heard = audio(`
import json, subprocess, film, resound
from pathlib import Path
def run(source, codec, limit=-1.5):
    tried = []
    resound.sound_filter = lambda info, lower: tried.append(lower) or "anull"
    resound.sound_encoder = lambda: []
    resound.temporary = lambda movie, suffix: Path("/tmp/nothing-here" + suffix)
    subprocess.run = lambda *args, **more: None
    film.true_peak = lambda path: source if Path(path).name == "narration.wav" else None if codec is None else round(source + codec - tried[-1], 1)
    lower = resound.held(Path("a.mp4"), Path("narration.wav"), {}, limit)
    return [tried, lower, resound.peak_line(None if codec is None else round(source + codec - lower, 1), limit, lower, Path("narration.wav"), True)]
rows = [run(-1.6, 0.1), run(-1.6, 0.4), run(-1.0, 0.1), run(-1.6, 2.1), run(-1.6, None)]
film.true_peak = lambda path: -1.6
print(json.dumps([rows, resound.peak_line(-1.2, -1.5, 0.0, Path("narration.wav"), False)]))`) as [[number[], number, string][], string]
        const [[fine, over, source, broken, unknown], unasked] = heard
        expect(fine).toEqual([[0], 0, 'Its true peak is -1.5 dBFS after the codec (limit -1.5).'])
        expect(over!.slice(0, 2)).toEqual([[0, 0.35], 0.35])
        expect(over![2]).toContain('with the sound 0.35 dB lower, because the codec raises its peaks')
        expect(source![1]).toBe(0)
        expect(source![2]).toContain('0.6 dB over it, and narration.wav has -1.0 dBFS before the codec')
        expect(broken![1]).toBe(0)
        expect(broken![2]).toContain('the codec adds more than the 0.5 dB that is taken from a sound')
        expect(unknown![2]).toContain('was not measured')
        // A film that gives no peak is told how to ask.
        expect(unasked).toContain('0.3 dB over it: the codec adds that. Give "target": { "peak": -1.5 } in the mix of film.json to take 0.5 dB or less from the sound for it.')
    }, 60_000)

    it('keeps the sound of a film that gives no peak, and says one thing of a movie in each step', async () => {
        const folder = await filmFolder()
        const movie = await built(folder, { output: 'Tiny-Film', mix: { seed: 3, loudness: -16 } })
        // The codec raises this sound over the limit of the film by some tenths. It stands for the mix of the film.
        const limit = await soundThatACodecRaises(join(folder, 'narration.wav'), 8.5)
        const settle = (mix: object) => audio('import json, sys, pathlib, film\nroot = pathlib.Path(sys.argv[1])\n(root / "film.json").write_text(sys.argv[2])\nfilm.write_mix_record(film.open_film(root, "resound"))\nprint("null")', [folder, JSON.stringify({ output: 'Tiny-Film', mix })])
        settle({ seed: 3, loudness: -16 })
        expect(tool('resound', folder).status).toBe(0)
        ffmpeg('-i', join(folder, 'narration.wav'), '-c:a', 'aac', '-b:a', '384k', '-ar', '48000', '-ac', '2', ...aacOptions(), join(folder, 'plain.m4a'))
        expect(measured(movie)).toEqual(measured(join(folder, 'plain.m4a')))
        expect(measured(movie).peak).toBeGreaterThan(limit + 0.05)
        // With a peak, resound holds it, and loudness reads the same peak of the same movie.
        settle({ seed: 3, loudness: -16, target: { peak: limit } })
        const held = /Its true peak is (-[\d.]+) dBFS after the codec \(limit -[\d.]+\), with the sound 0\.\d+ dB lower/.exec(tool('resound', folder).said.at(-1)!)
        expect(held).not.toBeNull()
        expect(Number(held![1])).toBeLessThanOrEqual(limit + 0.05)
        const { report, said } = read(folder, '--movie')
        expect(report.peak).toBe(Number(held![1]))
        expect(said.at(-1)).not.toContain('The true peak is')
    }, 240_000)

    it('prints the report of a mix as data alone, also when the marks of the picture are read for it', async () => {
        const folder = await filmFolder()
        await twoTakes(folder, { mix: { seed: 3, loudness: -16, effects: [{ sound: 'tap', mark: 'lands' }] } })
        await mkdir(join(folder, 'node_modules'))
        await symlink(resolve('.'), join(folder, 'node_modules', 'vizmatic'))
        await writeFile(join(folder, 'package.json'), '{ "type": "module" }')
        await writeFile(join(folder, 'film.ts'), `import { narrated, text, type SceneClock, type Stage } from 'vizmatic/stage'
import timing from './timing.json'
const scene = (s: Stage, c: SceneClock) => { s.add(text('One')); c.at(0.4, () => c.mark('lands')) }
export default narrated({ title: 'Two', timing, scenes: { hook: scene, close: scene } })
`)
        const result = spawnSync(process.execPath, ['--import', `file://${resolve('node_modules/tsx/dist/loader.mjs')}`, resolve('src/cli.ts'), 'narrated', 'mix', folder, '--json'], { encoding: 'utf8' })
        expect(result.status, result.stderr).toBe(0)
        const report = JSON.parse(result.stdout) as Report
        expect(report).toMatchObject({ sound: 'narration.wav', notes: [] })
        expect(report.scenes.length).toBe(2)
        // What the two steps say is on the error stream.
        expect(result.stderr).toContain('2 marks in')
        expect(result.stderr).toContain('pad: ')
    }, 120_000)

    it('moves the scenes of a score in the mix, and not their level alone', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        const scenes = long.scenes.map((scene, at) => ({ ...scene, beats: [{ ...beat(9, 3), wav: at ? 'b.wav' : 'a.wav' }] }))
        const timing = { ...TIMING, scenes }, script = { ...SCRIPT, scenes: SCRIPT.scenes.map((scene) => ({ ...scene, beats: [{ say: 'Will it run?', hold: 3 }] })) }
        // The second scene starts at 14, and its music is 9 dB lower.
        ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.1*sin(2*PI*800*t)*if(lt(t\\,13.5)\\,1\\,0.355)|0.1*sin(2*PI*810*t)*if(lt(t\\,13.5)\\,1\\,0.355):s=48000:d=27', join(folder, 'assets', 'score.wav'))
        const mix = async (level: number | string) => {
            await twoTakes(folder, { mix: { loudness: -20, music: { wav: 'assets/score.wav', carve: 0, duck: 0, level }, effects: [] } })
            for (const [name, hz] of [['a', 220], ['b', 330]] as const) ffmpeg('-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=9:sample_rate=24000`, join(folder, 'audio', `${name}.wav`))
            await writeFile(join(folder, 'timing.json'), JSON.stringify(timing))
            await writeFile(join(folder, 'script.json'), JSON.stringify(script))
            const result = tool('mix', folder, '--json')
            expect(result.status, result.stderr).toBe(0)
            return JSON.parse(result.stdout) as Report
        }
        const apart = (report: Report) => row(report, 'close').under! - row(report, 'hook').under!
        expect(apart(await mix(-6))).toBeGreaterThan(8)
        const auto = await mix('auto')
        expect(apart(auto)).toBeLessThan(4.1)
        expect(auto.scenes.map((each) => each.change)).toEqual([0, 0])
    }, 240_000)

    it('says the "level" that a section of a plan must have, and no level that a section cannot have', () => {
        const heard = audio(`
import json, loudness
plan = {"sections": [{"scene": "hook", "level": 4}, {"scene": "end"}, {"scene": "end", "beat": 1, "level": 5.5}]}
rows = [{"scene": "hook", "change": -1.0}, {"scene": "end", "change": 3.7}, {"scene": "new", "change": -14.0}]
print(json.dumps(loudness.section_levels(plan, rows)))`) as string
        expect(heard).toBe('sections[0] of hook 3, sections[1] of end 3.7, sections[2] of end 6 (the most, and 3.2 more is needed), a section of new -12 (the least, and 2.0 more is needed)')
    })
})
