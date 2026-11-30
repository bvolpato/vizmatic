import { spawnSync } from 'child_process'
import { mkdir, readFile, writeFile } from 'fs/promises'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { audio, built, ffmpeg, filmFolder, narratedMix, ready, SCRIPT, TIMING, tool, twoTakes, word } from './narrated-tools-support'

/** The loudness and the true peak of a WAV, as FFmpeg measures them. */
function measured(path: string) {
    const said = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
    const of = (name: RegExp) => Number(name.exec(said.slice(said.lastIndexOf('Summary')))![1])
    return { lufs: of(/I:\s+(-?[\d.]+) LUFS/), peak: of(/Peak:\s+(-?[\d.]+) dBFS/) }
}

interface Row { scene: string; voice: number; music: number | null; under: number | null; change: number; nearest: { beat: number; under: number } | null; effects: { loudness: number; at: number } | null }
interface Report { sound: string; target: { under: (number | null)[]; loudness: number; peak: number }; loudness: number; peak: number; under: number | null; scenes: Row[]; advice: string[]; notes: string[] }

const row = (report: Report, scene: string) => report.scenes.find((one) => one.scene === scene)!

describe.skipIf(!ready)('narration tools: loudness', () => {
    it('measures as the standard says: known tones, both channels, the two gates, and the peak between two samples', () => {
        const heard = audio(`
import json, numpy as np, meter
t = lambda seconds: np.arange(round(seconds * 48000)) / 48000
tone = lambda level, seconds, hz=997.0: (10 ** (level / 20) * np.sin(2 * np.pi * hz * t(seconds))).astype(np.float32)
both = lambda x: np.stack([x, x], axis=1)
read = lambda x: meter.integrated(meter.power(x))
join = lambda *parts: both(np.concatenate(parts))
quarter = (np.sin(2 * np.pi * 12000 * t(1) + np.pi / 4) * np.minimum(1, 20 * np.minimum(t(1), 1 - t(1)))).astype(np.float32)
print(json.dumps({
    "stereo": read(both(tone(-23, 4))), "mono": read(tone(-23, 4)), "column": read(tone(-23, 4)[:, None]), "left": read(np.stack([tone(-23, 4), 0 * tone(-23, 4)], axis=1)),
    "bass": read(both(tone(-23, 4, 40.0))), "air": read(both(tone(-23, 4, 8000.0))),
    "gate": read(join(tone(-36, 10), tone(-23, 40), tone(-36, 10))), "pause": read(join(tone(-23, 4), tone(-90, 8), tone(-23, 4))), "silent": read(both(0 * tone(0, 2))),
    "short": read(both(tone(-23, 0.2))), "peak": meter.true_peak(quarter), "samples": float(20 * np.log10(np.abs(quarter).max())), "none": str(meter.true_peak(np.zeros(100))),
    "loudest": meter.loudest(meter.power(join(tone(-40, 3), tone(-20, 1), tone(-40, 3)))),
}))`) as Record<string, number> & { loudest: number[]; none: string }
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
        // Each sample of this tone is 3 dB under its peak, which is between two samples.
        expect(heard['samples']).toBeCloseTo(-3.01, 1)
        expect(heard['peak']).toBeCloseTo(0, 1)
        expect(heard.none).toBe('-inf')
        expect(heard.loudest[0]).toBeCloseTo(-20, 1)
        expect(heard.loudest[1]).toBeGreaterThan(3.19)
        expect(heard.loudest[1]).toBeLessThan(3.81)
    }, 120_000)

    it('gives the same loudness and the same true peak as FFmpeg, for noise and for what has silence in it', async () => {
        const folder = await filmFolder()
        const signals = {
            pink: 'anoisesrc=color=pink:seed=3:amplitude=0.4:d=8:r=48000,pan=stereo|c0=c0|c1=0.5*c0',
            speech: 'anoisesrc=color=pink:seed=5:amplitude=0.6:d=10:r=48000,tremolo=f=0.3:d=0.95,highpass=f=200,pan=stereo|c0=c0|c1=c0',
            hot: 'anoisesrc=color=white:seed=9:amplitude=0.9:d=5:r=48000,lowpass=f=9000,pan=stereo|c0=c0|c1=-1*c0',
        }
        for (const [name, source] of Object.entries(signals)) {
            const wav = join(folder, `${name}.wav`)
            ffmpeg('-f', 'lavfi', '-i', source, '-c:a', 'pcm_s24le', wav)
            const ours = audio('import json, sys, meter, soundfile as sf\nx = sf.read(sys.argv[1], dtype="float32")[0]\nprint(json.dumps([meter.integrated(meter.power(x)), meter.true_peak(x)]))', [wav]) as number[]
            const theirs = measured(wav)
            // FFmpeg shows one decimal.
            expect(Math.abs(ours[0]! - theirs.lufs), name).toBeLessThan(0.11)
            expect(Math.abs(ours[1]! - theirs.peak), name).toBeLessThan(0.16)
        }
    }, 120_000)

    /** A film of two scenes of 10 and 12 seconds, whose words are all of their beats. */
    const beat = (seconds: number, hold = 0.5) => ({ say: 'Will it run?', text: 'Will it run?', wav: 'a.wav', duration: seconds, hold, words: [word('Will', 0), { text: 'it', start: 0.2, end: seconds / 2 }, { text: 'run', start: seconds / 2, end: seconds }] })
    const long = { ...TIMING, scenes: [{ ...TIMING.scenes[0]!, beats: [beat(5), beat(5)] }, { ...TIMING.scenes[1]!, beats: [beat(4), beat(8)] }] }
    const longScript = { ...SCRIPT, scenes: SCRIPT.scenes.map((scene, at) => ({ ...scene, beats: long.scenes[at]!.beats.map(({ say, hold }) => ({ say, hold })) })) }

    /** The stems of a film with a known level in each beat: noise with the loudness of a voice, and noise that is so many LU under it. */
    async function stems(levels: (number | null)[], more: { mix?: object; blow?: number; gain?: number; timing?: object; script?: object } = {}): Promise<string> {
        const folder = await filmFolder()
        await twoTakes(folder, { output: 'Tiny-Film', mix: { loudness: -20, music: { wav: 'assets/score.wav', level: -8 }, ...more.mix } })
        await writeFile(join(folder, 'timing.json'), JSON.stringify(more.timing ?? long))
        await writeFile(join(folder, 'script.json'), JSON.stringify(more.script ?? longScript))
        audio(`
import json, sys, numpy as np, soundfile as sf, film, meter
from pathlib import Path
root, levels, blow, gain = Path(sys.argv[1]), *json.loads(sys.argv[2])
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
(root / "stills").mkdir(exist_ok=True)
# A voice with no polish has one channel in its file.
sf.write(root / "stills/voice-only.wav", voice[:, 0], 48000, subtype="PCM_24")
sf.write(root / "stills/bed-only.wav", music, 48000, subtype="PCM_24")
if blow:
    sf.write(root / "stills/effects-only.wav", effects, 48000, subtype="PCM_24")
sf.write(root / "narration.wav", (voice + music + effects) * 10 ** (gain / 20), 48000, subtype="PCM_24")
print("null")`, [folder, JSON.stringify([levels, more.blow ?? 0, more.gain ?? 0])])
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
        // A beat where the music is louder than the voice is named also when its scene is inside.
        const covered = read(await stems([30, -2, 10, 10], { mix: { target: { under: [0.5, 40] } } }))
        expect(covered.said.at(-1)).toContain('The music is louder than the voice in hook/1 by 2.0 LU.')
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
        expect(loose.said.at(-1)).toContain('Give "target": { "peak": -1.5 } in the mix of film.json: then the limiter of the mix holds it.')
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
def film(levels, seconds=24.0):
    n = int(seconds * len(levels) * 48000)
    voice, music = [rng.exponential(size=n).astype(np.float32) * 1e-3 for _ in range(2)]
    scenes = []
    for k, level in enumerate(levels):
        a, b = k * seconds, (k + 1) * seconds - 1.0
        music[int(a * 48000):int((a + seconds) * 48000)] *= 0 if level is None else 10 ** (-level / 10)
        scenes.append(fader.Scene(a, b, np.arange(int(a * 48000), int(b * 48000))))
    ride = fader.ride(voice, music, scenes, (8.0, 12.0), loudness.under)
    speed = np.abs(np.diff(ride.gain[::480])) * 100
    inside = [float(np.ptp(ride.gain[int((scene.start + 8) * 48000):int((scene.end - 8) * 48000)])) for scene in scenes if scene.end - scene.start > 17]
    return {"level": ride.level, "moves": ride.moves, "under": ride.under, "speed": float(speed.max()), "inside": max(inside, default=0.0), "gain": [float(ride.gain[int((scene.start + scene.end) / 2 * 48000)]) for scene in scenes]}
print(json.dumps({"level": film([15.0, 15.0, 15.0]), "apart": film([6.0, 10.0, 15.0]), "rest": film([10.0, None, 14.5]), "far": film([0.0, 10.0, 25.0]), "short": film([6.0, 15.0, 6.0, 15.0], 5.0), "none": film([None, None])}))`) as Record<string, { level: number; moves: number[]; under: (number | null)[]; speed: number; inside: number; gain: number[] }>
        // Scenes that are near to each other have one level, in the middle of the target.
        expect(heard['level']!.moves.map((move) => Math.abs(move))).toEqual([0, 0, 0])
        expect(heard['level']!.level).toBeCloseTo(5, 0)
        // Scenes that are 9 LU apart are brought inside, with a fader that is slow and that stays where it is inside a scene.
        for (const under of heard['apart']!.under) {
            expect(under).toBeGreaterThan(7.99)
            expect(under).toBeLessThan(12.01)
        }
        expect(heard['apart']!.gain[2]! - heard['apart']!.gain[0]!).toBeGreaterThan(5)
        expect(heard['apart']!.speed).toBeLessThan(1.02)
        expect(heard['apart']!.inside).toBeLessThan(0.1)
        // The order of the scenes stays: the loud one is the loudest.
        expect(heard['apart']!.under[0]!).toBeLessThan(heard['apart']!.under[1]!)
        expect(heard['apart']!.under[1]!).toBeLessThan(heard['apart']!.under[2]!)
        // A scene with no music moves nothing, and is not lifted.
        expect(heard['rest']!.under[1]).toBeNull()
        expect(Math.abs(heard['rest']!.gain[1]! - heard['rest']!.level)).toBeLessThan(3)
        // What is far outside moves by some decibels only, and the report says that it is outside.
        expect(Math.max(...heard['far']!.moves.map((move) => Math.abs(move)))).toBeLessThan(6.001)
        expect(heard['far']!.speed).toBeLessThan(1.02)
        // The moves at the two sides of a short scene do not add up to a fast one.
        expect(heard['short']!.speed).toBeLessThan(1.3)
        expect(heard['none']).toMatchObject({ level: 0, moves: [0, 0] })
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
        expect(before.said).toContain('Give "target": { "peak": -1.5 } in the mix of film.json: then the limiter of the mix holds it.')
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
        expect(Math.abs(right.report.peak - measured(movie).peak)).toBeLessThan(0.16)
        expect(right.report.scenes.length).toBe(2)
        for (const one of mix.report.scenes) expect(Math.abs(row(right.report, one.scene).voice - one.voice)).toBeLessThan(0.3)
        // A movie that is over its target after the codec fails, and names the step that encodes the sound again.
        await writeFile(join(folder, 'film.json'), JSON.stringify({ output: 'Tiny-Film', mix: { seed: 3, loudness: -12, target: { peak: -9 } } }))
        const over = tool('loudness', folder, movie)
        expect(over.status).toBe(1)
        expect(over.said.at(-1)).toMatch(/dB over the target of -9, after the codec\. Encode the sound again with less of it, with no new picture: vizmatic narrated resound/)
        expect(over.stdout).toContain('note: the sound that is there is not the mix of now')
        // Without a mix there is nothing to measure.
        const empty = await filmFolder()
        await twoTakes(empty)
        expect(tool('loudness', empty).said).toEqual([`loudness: narration.wav is missing. Run the mix step first: vizmatic narrated mix ${empty}`])
        await writeFile(join(empty, 'narration.wav'), await readFile(join(folder, 'narration.wav')))
        expect(tool('loudness', empty).said).toEqual([`loudness: stills/voice-only.wav is missing. Run the mix step first, which writes it: vizmatic narrated mix ${empty}`])
    }, 240_000)

    it('takes from a sound what the codec added to its peaks, and leaves a sound that is over the limit by itself', () => {
        const heard = audio(`
import json, resound
from pathlib import Path
def run(source, codec, limit=-1.5):
    lowered = []
    resound.remux = lambda movie, sound, info, made, lower=0.0: lowered.append(lower)
    resound.true_peak = lambda path: source if path.name == "narration.wav" else None if codec is None else round(source + codec - lowered[-1], 1)
    return [lowered, resound.hold_peak(Path("a.mp4"), Path("narration.wav"), {}, Path("b.mp4"), limit)]
print(json.dumps([run(-1.6, 0.1), run(-1.6, 0.4), run(-1.0, 0.1), run(-1.6, 2.1), run(-1.6, None)]))`) as [number[], string][]
        const [fine, over, source, broken, unknown] = heard
        expect(fine).toEqual([[0], 'Its true peak is -1.5 dBFS after the codec (limit -1.5).'])
        expect(over![0]).toEqual([0, 0.35])
        expect(over![1]).toContain('The codec raised the true peak to -1.2 dBFS, so the sound was encoded again 0.35 dB lower: -1.6 dBFS')
        expect(source![0]).toEqual([0])
        expect(source![1]).toContain('0.6 dB over it: narration.wav has -1.0 dBFS before the codec')
        expect(broken![0]).toEqual([0])
        expect(unknown![1]).toContain('was not measured')
    }, 60_000)
})
