import { existsSync } from 'fs'
import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { audio, audioSamples, differencePeak, ffmpeg, filmFolder, plain, ready, tool, twoTakes } from './narrated-tools-support'

interface Sound { name: string; seconds: number; moment: number; loud: number; peak: number; first: number; last: number; same: boolean; other: boolean; finite: boolean }

/** The root mean square of one side of a part of a stereo track. Side 0 is the left. */
function level(samples: Float32Array, side: number, from: number, to: number): number {
    let sum = 0
    const a = Math.round(from * 48000), b = Math.round(to * 48000)
    for (let i = a; i < b; i++) sum += samples[2 * i + side]! ** 2
    return Math.sqrt(sum / Math.max(1, b - a))
}

describe.skipIf(!ready)('narration tools: the library of sounds', () => {
    it('makes each sound of the catalog at one loudness, with no click at its ends, and the same each time', () => {
        const sounds: Sound[] = audio(`
import json, numpy as np, checks, foley
from acoustics import loudness
rows = []
for name, about in checks.SOUND_EFFECTS.items():
    if "kind" not in about:
        continue
    # A crowd and a train take a second each, so one take of them is enough.
    x, moment = foley.render(name)
    cheap = name not in ("crowd", "train", "rain", "river", "fire", "radio")
    again = foley.render(name)[0] if cheap else x
    other = foley.render(name, seed=1)[0] if cheap else None
    peak = float(np.abs(x).max())
    rows.append(dict(name=name, seconds=len(x) / 48000, moment=moment, loud=loudness(x, 0.4, 0.8) if about["lasts"] == "loop" else loudness(x), peak=20 * np.log10(peak),
                     first=float(np.abs(x[0]).max()) / peak, last=float(np.abs(x[-1]).max()) / peak, same=bool(np.array_equal(x, again)), other=other is None or name in ("sub", "bass-drop", "success", "sonar", "alarm") or not np.array_equal(x, other[: len(x)]), finite=bool(np.isfinite(x).all())))
print(json.dumps(rows))`)
        expect(sounds.length).toBeGreaterThan(50)
        for (const sound of sounds) {
            expect(sound.finite, sound.name).toBe(true)
            expect(Math.abs(sound.loud), sound.name).toBeLessThan(0.1)
            expect(sound.peak, sound.name).toBeLessThan(15)
            expect(sound.first, sound.name).toBeLessThan(0.001)
            expect(sound.last, sound.name).toBeLessThan(0.001)
            expect(sound.same, sound.name).toBe(true)
            expect(sound.other, sound.name).toBe(true)
            expect(sound.moment, sound.name).toBeGreaterThanOrEqual(0)
            expect(sound.moment, sound.name).toBeLessThanOrEqual(sound.seconds)
        }
    }, 240_000)

    it('gives a sound its length, its size, its pitch, its material and its distance', () => {
        const heard = audio(`
import json, numpy as np, acoustics, foley
RATE = 48000
def falls(x):
    m = np.abs(x).reshape(len(x), -1).max(axis=1); hop = 240
    e = np.sqrt((m[: len(m) // hop * hop].reshape(-1, hop) ** 2).mean(axis=1)); p = int(e.argmax())
    return float(np.flatnonzero(e[p:] < e[p] * 10 ** -1.5)[0] * hop / RATE)
def tone(x):
    x = x.reshape(len(x), -1).mean(axis=1); s = np.abs(np.fft.rfft(x)); return float(np.fft.rfftfreq(len(x), 1 / RATE)[s.argmax()])
def center(x):
    x = x.reshape(len(x), -1).mean(axis=1); p = np.abs(np.fft.rfft(x)) ** 2; return float((p * np.fft.rfftfreq(len(x), 1 / RATE)).sum() / p.sum())
riser = foley.render("riser", 3.0)[0]
bed = foley.render("wind", 40.0)[0]
parts = [float(np.sqrt((bed[int(a * RATE) : int((a + 4) * RATE)] ** 2).mean())) for a in range(2, 34, 4)]
reel = foley.render("projector", 60.0, seed=3)[0]
beat = np.abs(reel.mean(axis=1))[: len(reel) // 48 * 48].reshape(-1, 48).mean(axis=1)
beats = [float(abs((w * np.exp(-2j * np.pi * 24 * np.arange(1500) / 1000)).mean()) / w.std()) for w in (beat[a : a + 1500] - beat[a : a + 1500].mean() for a in range(1000, 57000, 250))]
flat = foley.lay(np.random.RandomState(1).normal(size=(6 * RATE, 2)), 16.0, np.random.RandomState(2))
steps = [float(np.sqrt((flat[a : a + RATE // 10] ** 2).mean())) for a in range(RATE, 15 * RATE, RATE // 20)]
seam = min(steps) / max(steps)
far = acoustics.far(foley.render("clank")[0], 30.0)
first, last = [foley.render("flyby")[0][a:b] for a, b in ((4800, 24000), (-24000, -4800))]
print(json.dumps(dict(
    fall={m: falls(foley.render("knock", material=m)[0]) for m in ("wood", "stone", "metal")},
    glass=[tone(foley.render("glass-ting", pitch=p)[0]) for p in (0, 12)], small=[center(foley.render("knock", size=s)[0]) for s in (0.5, 2)],
    riser=[len(riser) / RATE, foley.render("riser", 3.0)[1], float(np.sqrt((riser[-4800:] ** 2).mean()) / np.sqrt((riser[:48000] ** 2).mean()))],
    whoosh=[foley.render("whoosh", s)[0].shape[0] / RATE for s in (0.4, 2.0)], bed=[len(bed) / RATE, min(parts) / max(parts)], seam=seam,
    far=[float(np.abs(far).max() / np.abs(foley.render("clank")[0]).max()), center(far) / center(foley.render("clank")[0])],
    sides=[float(np.abs(first[:, 0]).mean() / np.abs(first[:, 1]).mean()), float(np.abs(last[:, 0]).mean() / np.abs(last[:, 1]).mean())],
    beats=min(beats) / float(np.median(beats)),
    walk=[int((np.diff((np.abs(foley.render("steps", s)[0]).max(axis=1) > 0.8).astype(int)) == 1).sum() > 0) for s in (2.2, 6.0)])))`)
        // A thing of metal rings.
        expect(heard.fall.metal).toBeGreaterThan(1.5 * heard.fall.wood)
        expect(heard.fall.stone).toBeLessThan(heard.fall.metal)
        expect(heard.glass[1] / heard.glass[0]).toBeCloseTo(2, 1)
        expect(heard.small[0]).toBeGreaterThan(1.4 * heard.small[1])
        // A riser is as long as the film asks, its moment is its end, and it is loudest there.
        expect(heard.riser[0]).toBeCloseTo(3, 4)
        expect(heard.riser[1]).toBeCloseTo(3, 4)
        expect(heard.riser[2]).toBeGreaterThan(4)
        expect(heard.whoosh).toEqual([0.4, 2])
        // A bed that is longer than one take has no hole where its pieces cross.
        expect(heard.bed[0]).toBeCloseTo(40, 3)
        expect(heard.bed[1]).toBeGreaterThan(0.15)
        // Where two pieces cross, the level stays.
        expect(heard.seam).toBeGreaterThan(0.8)
        // What beats keeps its beat there: the claw of a projector pulls 24 times in each second, also where two takes of it cross.
        expect(heard.beats).toBeGreaterThan(0.75)
        expect(heard.far[0]).toBeLessThan(0.3)
        expect(heard.far[1]).toBeLessThan(0.97)
        // A thing that goes by comes from the left and leaves at the right.
        expect(heard.sides[0]).toBeGreaterThan(1.5)
        expect(heard.sides[1]).toBeLessThan(0.67)
    }, 120_000)

    it('puts a sound on a mark of the picture to the sample, from the side where the thing is, and makes the mix again when the mark moves', async () => {
        const folder = await filmFolder()
        const settings = { seed: 3, swells: [], levels: { under: -60, pause: -60, card: -60 } }
        await twoTakes(folder, { mix: { ...settings, effects: [{ sound: 'die', mark: 'lands' }, { sound: 'riser', mark: 'opens', scene: 'close' }] } })
        const missing = tool('mix', folder)
        expect(missing.status).not.toBe(0)
        expect(missing.said.join('\n') + missing.stderr).toContain('audio/marks.json is missing')
        const marks = (lands: number, duration = 8.5) => writeFile(join(folder, 'audio', 'marks.json'), JSON.stringify({ duration, marks: [
            { name: 'lands', scene: 'hook', time: lands, x: -1 }, { name: 'opens', scene: 'close', time: 6.8 }, { name: 'lands', scene: 'close', time: 7.2, x: 0.9 },
        ] }))
        await marks(2.9, 11)
        expect(tool('mix', folder).stderr).toContain('is of another timing')
        await marks(2.9)
        const mixed = tool('mix', folder)
        expect(mixed.status, mixed.stderr).toBe(0)
        const effects = audioSamples(join(folder, 'stills', 'effects-only.wav'))
        // Nothing before the mark, and the hit in its first hundredth of a second.
        expect(level(effects, 0, 2.7, 2.8999)).toBeLessThan(1e-6)
        expect(level(effects, 0, 2.9, 2.91)).toBeGreaterThan(0.01)
        expect(level(effects, 0, 2.9, 2.91)).toBeGreaterThan(2 * level(effects, 1, 2.9, 2.91))
        expect(level(effects, 1, 7.2, 7.21)).toBeGreaterThan(1.5 * level(effects, 0, 7.2, 7.21))
        // The riser ends on its mark. Only the answer of the room is there after it.
        expect(level(effects, 0, 6.7, 6.79)).toBeGreaterThan(8 * level(effects, 0, 6.95, 7.1))
        const current = () => JSON.parse(plain('verify', folder, '--step', 'build', '--json').stdout).mix.current
        expect(JSON.parse(plain('verify', folder, '--step', 'build', '--json').stdout).marks).toBe(true)
        expect(current()).toBe(true)
        await marks(3.1)
        expect(current()).toBe(false)
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { effects: [{ sound: 'die', mark: 'rolls' }] } }))
        const unknown = tool('mix', folder)
        expect(unknown.said.join('\n') + unknown.stderr).toContain("no scene marks \"rolls\". The marks of the film are: lands, opens. Mark the moment in the scene, with c.mark('rolls')")
    }, 240_000)

    it('makes a sound as long as the words that it goes with, and moves it across the picture', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=900:duration=2:sample_rate=48000', join(folder, 'assets', 'tone.wav'))
        const settings = { seed: 3, swells: [], levels: { under: -60, pause: -60, card: -60 } }
        const effects = async (list: unknown[]) => {
            await twoTakes(folder, { mix: { ...settings, effects: list } })
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return { samples: audioSamples(join(folder, 'stills', 'effects-only.wav')), out: result.stdout }
        }
        // From a word to the start of the next scene, and from left to right.
        const { samples, out } = await effects([{ sound: 'whoosh', scene: 'hook', word: 'run', until: { scene: 'close' }, pan: [-1, 1], distance: 0.5 }])
        expect(out).toContain('2.00s to    4.00s  whoosh')
        expect(level(samples, 0, 2.4, 2.7)).toBeGreaterThan(1.5 * level(samples, 1, 2.4, 2.7))
        expect(level(samples, 1, 3.4, 3.7)).toBeGreaterThan(1.5 * level(samples, 0, 3.4, 3.7))
        // The fastest point of a whoosh with no length is on its time.
        expect((await effects([{ sound: 'whoosh', at: 5 }])).out).toContain('its moment at 5.00s')
        // A WAV takes a place too, at its own level. 6 dB less is half of it.
        const wav = (more: object) => effects([{ wav: 'assets/tone.wav', at: 3, distance: 1, ...more }])
        const loud = level((await wav({})).samples, 0, 3.5, 4), soft = level((await wav({ level: -6 })).samples, 0, 3.5, 4)
        expect(loud / soft).toBeCloseTo(2, 1)
        // A move in the picture gives the sound its length.
        await twoTakes(folder, { mix: { ...settings, effects: [{ sound: 'whoosh', mark: 'flies' }] } })
        await writeFile(join(folder, 'audio', 'marks.json'), JSON.stringify({ duration: 8.5, marks: [{ name: 'flies', scene: 'hook', time: 5, seconds: 1.5, x: [-1, -0.9, -0.5, 0.6, 0.9, 1] }] }))
        expect(tool('mix', folder).stdout).toContain('5.00s to    6.50s  whoosh')
    }, 240_000)

    it('keeps a bed under its scene, and makes room in it for the voice as in a score', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        // A tone in the band of the voice, in the middle, and a tone of the bass.
        ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.02*sin(2*PI*800*t)+0.02*sin(2*PI*70*t):s=48000:d=2', join(folder, 'assets', 'hum.wav'))
        const settings = { seed: 3, swells: [], levels: { under: -60, pause: -60, card: -60 } }
        await twoTakes(folder, { mix: { ...settings, effects: [{ wav: 'assets/hum.wav', scene: 'close', bed: true }] } })
        const result = tool('mix', folder)
        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toContain('3.65s to    8.50s  bed assets/hum.wav')
        expect(result.stdout).toMatch(/beds [\d.]+ LU under the voice\n/)
        const bed = audioSamples(join(folder, 'stills', 'effects-only.wav'))
        const at = (frequency: number, from: number, to: number) => {
            let c = 0, s = 0
            for (let i = Math.round(from * 48000); i < Math.round(to * 48000); i++) { c += bed[2 * i]! * Math.cos(2 * Math.PI * frequency * i / 48000); s += bed[2 * i]! * Math.sin(2 * Math.PI * frequency * i / 48000) }
            return 20 * Math.log10(2 * Math.hypot(c, s) / ((to - from) * 48000))
        }
        // The voice speaks from 4 to 5.5. Under it, the band of the voice gives up more than the bass does.
        expect(at(70, 4.6, 5) - at(800, 4.6, 5)).toBeGreaterThan(7)
        expect(level(bed, 0, 2, 3.6)).toBeLessThan(1e-6)
        const invalid: [Record<string, unknown>, string][] = [
            [{ sound: 'coin', at: 1, bed: true }, 'mix.effects[0].bed: "coin" does not stay. A bed is one of: '],
            [{ sound: 'coin', at: 1, seconds: 2 }, 'mix.effects[0].seconds: "coin" has its own length'],
            [{ sound: 'rain', at: 1, seconds: 2, until: { at: 4 } }, 'mix.effects[0]: has both "seconds" and "until"'],
            [{ sound: 'coin', at: 1, material: 'snow' }, 'mix.effects[0].material: "coin" is not made of snow. Give one of: wood, stone, glass, metal, felt'],
            [{ sound: 'glass-ting', at: 1, material: 'metal' }, 'mix.effects[0].material: "glass-ting" is not made of metal. Remove it'],
            [{ sound: 'tap', at: 1, pitch: 3 }, 'mix.effects[0].pitch: "tap" does not have it'],
            [{ wav: 'assets/hum.wav', at: 1, speed: 2 }, 'mix.effects[0].speed: a WAV does not have it'],
            [{ sound: 'coin', at: 1, gain: 1, level: -3 }, 'mix.effects[0]: has both "gain" and "level"'],
            [{ sound: 'coin', at: 1, size: 9 }, 'mix.effects[0].size: 9 is not allowed. Give a number from 0.25 to 4'],
            [{ sound: 'coin', at: 1, pan: [0, 2] }, 'mix.effects[0].pan: list is not allowed'],
            [{ sound: 'coin', at: 1, distance: 0 }, 'mix.effects[0].distance: 0 is not allowed. Give meters from 0.3 to 300'],
            [{ sound: 'coin', mark: 'lands', at: 1 }, 'mix.effects[0].at: is beside "mark", which is a time by itself'],
            [{ sound: 'coin' }, 'mix.effects[0]: has no time. Give one of "at", "intro" and "scene", or a "mark" of the picture'],
        ]
        for (const [effect, message] of invalid) {
            await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { effects: [effect] } }))
            const said = plain('verify', folder, '--step', 'mix')
            expect(said.status, message).not.toBe(0)
            expect(said.said.join('\n') + said.stderr).toContain(message)
        }
    }, 240_000)

    it('ends a bed with its scene, gives it its own level, and lowers all of it under the voice', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        ffmpeg('-f', 'lavfi', '-i', 'aevalsrc=0.02*sin(2*PI*70*t):s=48000:d=2', join(folder, 'assets', 'hum.wav'))
        const settings = { seed: 3, swells: [], levels: { under: -60, pause: -60, card: -60 } }
        const run = async (list: unknown[], music?: object) => {
            await twoTakes(folder, { mix: music ? { music: { wav: 'assets/hum.wav', ...music }, effects: list } : { ...settings, effects: list } })
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return { samples: audioSamples(join(folder, 'stills', 'effects-only.wav')), out: result.stdout }
        }
        // The scene of the hook ends at 3.5, and its picture a quarter of a second later. The first word of the close is at 4.
        const { samples, out } = await run([{ sound: 'rain', scene: 'hook', bed: true }])
        expect(out).toContain('1.00s to    3.75s  bed rain')
        expect(level(samples, 0, 3.8, 8)).toBe(0)
        const loud = (text: string) => Number(/bed rain, ([-+][\d.]+) LU/.exec(text)![1])
        expect(loud(out)).toBeLessThan(-18)
        // A bed that starts inside a scene ends with it too, and so does one on a mark of the scene.
        expect((await run([{ sound: 'rain', scene: 'hook', offset: 0.5, bed: true }])).out).toContain('2.00s to    3.75s  bed rain')
        expect((await run([{ sound: 'rain', scene: 'hook', beat: 0, word: 'run', bed: true }])).out).toContain('2.00s to    3.75s  bed rain')
        await writeFile(join(folder, 'audio', 'marks.json'), JSON.stringify({ duration: 8.5, marks: [{ name: 'starts', scene: 'hook', time: 2.2 }] }))
        const onMark = async (more: object) => { await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { ...settings, effects: [{ sound: 'rain', mark: 'starts', bed: true, ...more }] } })); return tool('mix', folder).stdout }
        expect(await onMark({ scene: 'hook' })).toContain('2.20s to    3.75s  bed rain')
        expect(await onMark({ seconds: 4 })).toContain('2.20s to    6.20s  bed rain')
        // The duck lowers what the voice does not cover too: here by 12 dB, in a film with a score that says so.
        const bed = (samples: Float32Array) => 20 * Math.log10(level(samples, 0, 4.8, 5.2) / level(samples, 0, 7.6, 7.9))
        const music = (duck: number) => run([{ wav: 'assets/hum.wav', scene: 'close', bed: true }], { level: -30, carve: 0, duck, attack: 0.1, release: 0.3, minPause: 0.4 })
        expect(bed((await music(0)).samples) - bed((await music(12)).samples)).toBeGreaterThan(6)
    }, 300_000)

    it('says which sound covers words, once for each effect, and measures each sound alone', async () => {
        const folder = await filmFolder()
        const settings = { seed: 3, swells: [], levels: { under: -60, pause: -60, card: -60 } }
        const run = async (list: unknown[]) => {
            await twoTakes(folder, { mix: { ...settings, effects: list } })
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return result.stdout
        }
        // The voice of the close speaks from 4 to 5.5.
        const out = await run([{ sound: 'alarm', at: 4, seconds: 1.5, level: 6 }, { sound: 'data', at: 4, level: -30 }, { sound: 'alarm', at: 7, seconds: 1 }])
        const said = out.split('\n').filter((line) => line.includes('can cover words'))
        expect(said).toHaveLength(1)
        expect(said[0]).toMatch(/mix\.effects\[0\] \(alarm\) is \d+ dB (under|over) the voice at [45]\.\d\ds, in close\/0/)
        // The advice starts from the level that the film has, so to follow it is enough.
        const advised = Number(/a "level" of (-?\d+) or less/.exec(said[0]!)![1])
        expect(await run([{ sound: 'alarm', at: 4, seconds: 1.5, level: advised }])).not.toContain('can cover words')
        expect(await run([{ sound: 'alarm', at: 4, seconds: 1.5, level: advised + 2 }])).toContain('can cover words')
        // A soft sound under a loud one has its own level in the report.
        const soft = Number(/data, ([-+][\d.]+) LU/.exec(out)![1])
        expect(soft).toBeLessThan(-35)
        // Four marks of one name are one line.
        await writeFile(join(folder, 'audio', 'marks.json'), JSON.stringify({ duration: 8.5, marks: [4, 4.4, 4.8, 5.1].map((time) => ({ name: 'rings', scene: 'close', time })) }))
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { ...settings, effects: [{ sound: 'alarm', mark: 'rings', level: 8 }] } }))
        const four = tool('mix', folder).stdout.split('\n').filter((line) => line.includes('can cover words'))
        expect(four).toHaveLength(1)
        expect(four[0]).toContain('and 3 more of it')
    }, 240_000)

    it('takes the first mark after the start, the marks of one scene, and another take for each sound of one name', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=900:duration=2:sample_rate=48000', join(folder, 'assets', 'tone.wav'))
        const settings = { seed: 3, swells: [], levels: { under: -60, pause: -60, card: -60 } }
        const run = async (list: unknown[]) => {
            await twoTakes(folder, { mix: { ...settings, effects: list } })
            await writeFile(join(folder, 'audio', 'marks.json'), JSON.stringify({ duration: 8.5, marks: [
                { name: 'stops', scene: 'hook', time: 2 }, { name: 'stops', scene: 'hook', time: 3.2 }, { name: 'stops', scene: 'close', time: 6 },
                { name: 'flies', scene: 'close', time: 6, seconds: 1, x: Array.from({ length: 31 }, (_, k) => (k < 22 ? -1 : -1 + 2 * (k - 21) / 9)) },
            ] }))
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return { samples: audioSamples(join(folder, 'stills', 'effects-only.wav')), out: result.stdout }
        }
        expect((await run([{ sound: 'whoosh', at: 2.5, until: { mark: 'stops' } }])).out).toContain('2.50s to    3.20s  whoosh')
        const close = (await run([{ sound: 'click', mark: 'stops', scene: 'close' }])).out
        expect(close.match(/ click,/g)).toHaveLength(1)
        expect(close).toContain('6.00s to')
        // Two sounds of one name are two takes of it.
        const { samples } = await run([{ sound: 'knock', at: 1.2, pan: 0 }, { sound: 'knock', at: 6.2, pan: 0 }])
        let same = 0, all = 0
        for (let i = 0; i < 0.12 * 48000; i++) { const a = samples[2 * (1.2 * 48000 + i)]!, b = samples[2 * (6.2 * 48000 + i)]!; same += a * b; all += a * a }
        expect(Math.abs(same / all - 1)).toBeGreaterThan(0.02)
        // The air of a thing that moves late is loudest late.
        const moved = (await run([{ sound: 'whoosh', mark: 'flies' }])).samples
        const power = (from: number, to: number) => level(moved, 0, from, to) + level(moved, 1, from, to)
        expect(power(6.65, 6.85)).toBeGreaterThan(1.6 * power(6.35, 6.5))
        // A gain is the factor of the WAV, and a place moves a sound that has two sides of its own.
        const wav = async (more: object) => level((await run([{ wav: 'assets/tone.wav', at: 3, distance: 1, ...more }])).samples, 0, 3.5, 4)
        expect((await wav({ gain: 0.5 })) / (await wav({ gain: 0.25 }))).toBeCloseTo(2, 1)
        const right = (await run([{ sound: 'page', at: 6, pan: 1 }])).samples
        expect(level(right, 1, 5.9, 6.3)).toBeGreaterThan(1.8 * level(right, 0, 5.9, 6.3))
        // A thing that goes by has no way of its own when the picture has one.
        const left = (await run([{ sound: 'flyby', at: 6, pan: [1, -1] }])).samples
        expect(level(left, 1, 5.5, 5.8)).toBeGreaterThan(1.3 * level(left, 0, 5.5, 5.8))
        expect(level(left, 0, 6.2, 6.5)).toBeGreaterThan(1.3 * level(left, 1, 6.2, 6.5))
    }, 300_000)

    it('mixes a film with no new sound as it did before', async () => {
        const folder = await filmFolder()
        const effects = [{ sound: 'tap', at: 3 }, { sound: 'bell', at: 3.2, until: { at: 3.6 } }]
        await twoTakes(folder, { mix: { seed: 3, swells: [], effects } })
        expect(tool('mix', folder).status).toBe(0)
        const raw = join(folder, 'stills', 'mix-raw.wav')
        const before = audioSamples(raw)
        // The effects alone are all of them, so that a meter can read them beside the voice.
        const alone = join(folder, 'stills', 'effects-only.wav')
        expect(level(audioSamples(alone), 0, 3, 3.02)).toBeGreaterThan(0.001)
        expect(level(audioSamples(alone), 0, 7, 7.3)).toBe(0)
        // A sound with a place goes to its own track, so the first five stay on theirs with the gains that they had.
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { seed: 3, swells: [], effects: [...effects, { sound: 'click', at: 7, level: -20 }] } }))
        // The report has the time of each sound, also of those with a place.
        expect(tool('mix', folder).stdout).toContain('effects at 3.00s, 3.20s, 7.00s;')
        const after = audioSamples(raw)
        expect(differencePeak(after, before, 0, 6.99)).toBeLessThan(1e-6)
        expect(differencePeak(after, before, 7, 7.3)).toBeGreaterThan(0.001)
        expect(level(audioSamples(alone), 0, 7, 7.3)).toBeGreaterThan(0.001)
        // A sound that leads to a moment near the start of the film is not whole, and the report says so.
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { seed: 3, swells: [], effects: [{ sound: 'riser', at: 0.5, until: { at: 3 } }, { sound: 'reverse', at: 0.5 }] } }))
        const early = tool('mix', folder).stdout
        expect(early.split('\n').filter((line) => line.includes('its start is before the start of the film'))).toEqual([expect.stringContaining('reverse')])
        // The track of the sounds alone goes with the last of them.
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { seed: 3, swells: [], effects: [] } }))
        expect(tool('mix', folder).status).toBe(0)
        expect(existsSync(alone)).toBe(false)
    }, 180_000)
})
