import { spawnSync } from "child_process"
import { existsSync } from "fs"
import { mkdir, readFile, utimes, writeFile } from "fs/promises"
import { join } from "path"
import { describe, expect, it } from "vitest"
import { audio, audioSamples, differencePeak, ffmpeg, filmFolder, loudness, narratedMix, plain, ready, tool, twoTakes } from "./narrated-tools-support"

/** The loudness of a WAV in LUFS, and its true peak in decibels, as FFmpeg measures them. */
function measured(path: string) {
    const said = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
    const of = (name: RegExp) => Number(name.exec(said.slice(said.lastIndexOf('Summary')))![1])
    return { lufs: of(/I:\s+(-?[\d.]+) LUFS/), peak: of(/Peak:\s+(-?[\d.]+) dBFS/) }
}

describe.skipIf(!ready)("narration tools: effects", () => {
    it('mixes only the selected named effects through the public CLI, in author order and at quiet gains', async () => {
        const folder = await filmFolder()
        await twoTakes(folder, { mix: { seed: 3, swells: [], effects: [] } })
        const raw = join(folder, 'stills', 'mix-raw.wav')
        const empty = narratedMix(folder)
        expect(empty.status, empty.stderr).toBe(0)
        expect(empty.stdout).toContain('effects at ;')
        const baseline = audioSamples(raw)
        // Both empty lists leave the same voice and pad, including the existing peak scaling.
        const emptySound = await readFile(raw)
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { seed: 3, swells: [], chimes: [] } }))
        const noChimes = tool('mix', folder)
        expect(noChimes.status, noChimes.stderr).toBe(0)
        expect((await readFile(raw)).equals(emptySound)).toBe(true)
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { seed: 3, swells: [], effects: [
            { sound: 'resolve', at: -2 },
            { sound: 'tap', intro: 0.2 },
            { sound: 'slide', scene: 'hook', word: 'run', offset: 0.7 },
            { sound: 'latch', scene: -1, beat: -1, edge: 'end', offset: 0.5 },
            { sound: 'bell', at: 3.2, until: { at: 3.6 } },
        ] } }))
        const named = narratedMix(folder)
        expect(named.status, named.stderr).toBe(0)
        expect(named.stdout).toContain('effects at 6.50s, 0.20s, 2.70s, 6.00s, 3.20s;')
        expect(named.stdout).not.toContain('chimes at')
        const selected = audioSamples(raw)
        for (const [from, to] of [[0.2, 0.5], [2.7, 3.1], [3.2, 3.6], [6, 6.3], [6.5, 7.3]]) {
            const peak = differencePeak(selected, baseline, from!, to!)
            expect(peak).toBeGreaterThan(0.025)
            expect(peak).toBeLessThan(0.055)
        }
        for (const [from, to] of [[0, 0.2], [0.5, 2.7], [3.1, 3.2], [3.6, 6], [7.3, 8.5]]) expect(differencePeak(selected, baseline, from!, to!)).toBe(0)
    }, 180_000)

    it('places the authored WAV after speech and invalidates the mix when its samples change', async () => {
        const folder = await filmFolder()
        const settings = { seed: 3, swells: [], levels: { under: -40, pause: -40 } }
        await twoTakes(folder, { mix: { ...settings, effects: [] } })
        const raw = join(folder, 'stills', 'mix-raw.wav')
        const mix = () => {
            const result = narratedMix(folder)
            expect(result.status, result.stderr).toBe(0)
            return audioSamples(raw)
        }
        const baseline = mix()
        const wav = 'assets/click.wav'
        await mkdir(join(folder, 'assets'))
        await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { ...settings, effects: [
            { wav, scene: 'hook', beat: 0, edge: 'end' },
        ] } }))
        const source = join(folder, wav)
        const current = () => JSON.parse(plain('verify', folder, '--step', 'build', '--json').stdout).mix.current
        for (const frequency of [660, 990]) {
            ffmpeg('-f', 'lavfi', '-i', `sine=frequency=${frequency}:duration=0.125:sample_rate=48000`, source)
            await utimes(source, 1000000000, 1000000000)
            if (frequency === 990) expect(current()).toBe(false)
            const selected = mix()
            expect(current()).toBe(true)
            expect(differencePeak(selected, baseline, 0, 2.5)).toBe(0)
            expect(differencePeak(selected, baseline, 2.625, 8.5)).toBe(0)
            const clip = audioSamples(source)
            let error = 0
            for (let i = 0; i < clip.length; i++) {
                const left = 2 * (2.5 * 48000 + i)
                error = Math.max(error, Math.abs(selected[left]! - baseline[left]! - clip[i]!))
            }
            expect(error).toBeLessThan(0.000001)
        }
    }, 180_000)

    it('plays the score of a film at its level, makes room for the voice in the band of the voice only, and makes the mix again when the score changes', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        const score = join(folder, 'assets', 'score.wav'), bed = join(folder, 'stills', 'bed-only.wav')
        // A bass, a tone in the band of the voice, and air: in the middle, and one more tone in the sides.
        const tones = (middle: string, seconds = 12) => ffmpeg('-f', 'lavfi', '-i', `aevalsrc=${middle}+0.1*sin(2*PI*1200*t)|${middle}-0.1*sin(2*PI*1200*t):s=44100:d=${seconds}`, score)
        tones('0.1*sin(2*PI*70*t)+0.1*sin(2*PI*800*t)+0.1*sin(2*PI*11000*t)')
        await twoTakes(folder, { mix: { music: { wav: 'assets/score.wav', level: -12, carve: 10, duck: 2, attack: 0.1, release: 0.3, minPause: 0.6 }, effects: [] } })
        const current = () => JSON.parse(plain('verify', folder, '--step', 'build', '--json').stdout).mix.current
        const first = narratedMix(folder)
        expect(first.status, first.stderr).toBe(0)
        expect(first.stdout).toContain('in the band of the voice: voice')
        expect(current()).toBe(true)
        // The level of one tone in the middle or in the sides, in decibels, in a part of the bed.
        const samples = audioSamples(bed)
        const level = (frequency: number, from: number, to: number, side = false, of = samples) => {
            let c = 0, s = 0
            const a = Math.round(from * 48000), n = Math.round((to - from) * 48000)
            for (let i = a; i < a + n; i++) { const value = (of[2 * i]! + (side ? -1 : 1) * of[2 * i + 1]!) / 2, angle = 2 * Math.PI * frequency * i / 48000; c += value * Math.cos(angle); s += value * Math.sin(angle) }
            return 20 * Math.log10(2 * Math.hypot(c, s) / n)
        }
        // The hook speaks from 1.5 to 2.5, and the next words come at 4.
        const moved = (frequency: number, side = false) => level(frequency, 3.2, 3.6, side) - level(frequency, 1.7, 2.1, side)
        expect(moved(800)).toBeCloseTo(12, 0)
        for (const frequency of [70, 11000]) expect(Math.abs(moved(frequency) - 2)).toBeLessThan(0.9)
        expect(moved(1200, true)).toBeCloseTo(2, 1)
        // The room is there by the first word.
        expect(level(800, 1.46, 1.5) - level(800, 1.7, 2.1)).toBeLessThan(1.2)
        // In a pause that is shorter than `minPause`, the score does not come up.
        await twoTakes(folder, { mix: { music: { wav: 'assets/score.wav', level: -12, carve: 10, duck: 2, attack: 0.1, release: 0.3, minPause: 2 }, effects: [] } })
        expect(narratedMix(folder).status).toBe(0)
        const held = audioSamples(bed)
        expect(Math.abs(level(800, 3.2, 3.6, false, held) - level(800, 1.7, 2.1, false, held))).toBeLessThan(0.1)
        // The film is 8.5 seconds long. A longer score ends with it, at no level.
        expect(samples.length).toBe(8.5 * 48000 * 2)
        expect(Math.abs(samples.at(-1)!)).toBeLessThan(0.001)
        // The mix for the render has one gain, so a pause and a sentence keep their difference, and no sample moves.
        const raw = join(folder, 'stills', 'mix-raw.wav'), done = join(folder, 'narration.wav')
        const apartBy = (path: string) => 20 * Math.log10(loudness(path, 1.7, 2.3) / loudness(path, 3, 3.6))
        expect(Math.abs(apartBy(done) - apartBy(raw))).toBeLessThan(0.3)
        const before = audioSamples(raw), after = audioSamples(done)
        expect(after.length).toBe(before.length)
        const same = (shift: number) => { let sum = 0; for (let i = 1.7 * 48000; i < 2.2 * 48000; i++) sum += before[2 * i]! * after[2 * (i + shift)]!; return sum }
        expect(Array.from({ length: 481 }, (_, i) => i - 240).reduce((a, b) => (same(b) > same(a) ? b : a))).toBe(0)
        tones('0.1*sin(2*PI*700*t)')
        await utimes(score, 1000000000, 1000000000)
        expect(current()).toBe(false)
    }, 240_000)

    it('moves a score in a pause so slowly and so little that nobody hears a fader', () => {
        // Two takes with a pause of each length between them, a first word at one second, and an end of 1.2 seconds.
        const heard = audio(`
import json, sys, numpy as np, checks, studio
music = checks.MUSIC
def depth(head, pause, tail, least=music["minPause"]):
    tone = lambda seconds: 0.3 * np.sin(2 * np.pi * 300 * np.arange(round(seconds * 48000)) / 48000)
    voice = np.concatenate([np.zeros(round(head * 48000)), tone(2), np.zeros(round(pause * 48000)), tone(2), np.zeros(round(tail * 48000))])
    room = studio.room(studio.spoken(voice, 48000), music["attack"], music["release"], least)
    return (1 - room) * (music["carve"] + music["duck"]), round(100 * head), round(100 * (head + 2 + pause))
lengths = np.arange(1.0, 8.0, 0.05)
rise, up, down, at_word, ends = [], [], [], [], []
for pause in lengths:
    gain, first, word = depth(1.0, pause, 1.2)
    rise.append(gain.max()), at_word.append(gain[word]), ends.append(max(gain[0], gain[-1]))
    # A film can ask for music in each pause. The score does not move faster then.
    for speed in (np.diff(gain) * 100, np.diff(depth(1.0, pause, 1.2, 0)[0]) * 100):
        up.append(speed.max()), down.append(-speed.min())
wide, card = depth(8.0, 1.0, 8.0)[0], depth(2.2, 1.0, 2.2)[0]
print(json.dumps({"lengths": lengths.tolist(), "rise": rise, "up": max(up), "down": max(down), "word": max(at_word), "ends": max(ends), "wide": [wide[0], wide[-1]], "card": [card[0], card[-1]], "speed": [-np.diff(wide).min() * 100, np.diff(wide).max() * 100]}))
`) as { lengths: number[]; rise: number[]; up: number; down: number; word: number; ends: number; wide: number[]; card: number[]; speed: number[] }
        const rise = (pause: number) => heard.rise[heard.lengths.findIndex((length) => length > pause - 0.001)]!
        expect(rise(2.4)).toBe(0)
        expect(rise(3)).toBeLessThan(3)
        expect(rise(5.5)).toBeGreaterThan(10)
        // A longer pause has more music, with no step from one length to the next.
        const steps = heard.rise.slice(1).map((value, i) => value - heard.rise[i]!)
        expect(Math.min(...steps)).toBeGreaterThan(-0.001)
        expect(Math.max(...steps)).toBeLessThan(0.5)
        // Decibels in one second. A score moves by itself at this speed.
        expect(heard.up).toBeLessThan(5.5)
        expect(heard.down).toBeLessThan(8.5)
        expect(heard.word).toBeLessThan(0.01)
        // At the start and at the end of a film there is one move, so it needs a half of the time.
        expect(heard.ends).toBeLessThan(0.1)
        expect(Math.min(...heard.card)).toBeGreaterThan(5)
        expect(Math.min(...heard.wide)).toBeGreaterThan(10)
        expect(heard.speed[0]).toBeGreaterThan(7)
        expect(heard.speed[1]).toBeGreaterThan(4.5)
    }, 60_000)

    it('leaves a score as it is when the film asks for no room', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=800:duration=8.5:sample_rate=48000', join(folder, 'assets', 'score.wav'))
        const apart = async (carve: number) => {
            await twoTakes(folder, { mix: { music: { wav: 'assets/score.wav', carve, duck: 0, attack: 0.2, minPause: 0.5 }, effects: [] } })
            const result = narratedMix(folder)
            expect(result.status, result.stderr).toBe(0)
            const bed = join(folder, 'stills', 'bed-only.wav')
            return 20 * Math.log10(loudness(bed, 0.2, 0.8) / loudness(bed, 1.8, 2.3))
        }
        expect(Math.abs(await apart(0))).toBeLessThan(0.2)
        expect(await apart(12)).toBeGreaterThan(11)
    }, 240_000)

    it('polishes a voice without a change of its level or of its time', () => {
        // The level of one tone in a part of a track, and what the polish does to it, in decibels.
        const heard = audio(`
import json, numpy as np, studio
rate = 48000
t = np.arange(4 * rate) / rate
tone = lambda frequency, gain=1.0: gain * np.sin(2 * np.pi * frequency * t)
polished = lambda voice: studio.polish(voice.astype(np.float32), rate)
def level(x, frequency, a=0.5, b=3.5):
    part = slice(int(a * rate), int(b * rate))
    return 20 * np.log10(2 * abs(np.mean(x[part] * np.exp(-2j * np.pi * frequency * t[part]))) + 1e-12)
def moved(voice, *frequencies):
    out = polished(voice).mean(axis=1)
    return [level(out, f) - level(voice, f) for f in frequencies]
mud, middle, presence, air = moved(0.05 * (tone(280) + tone(1000) + tone(3400) + tone(14000)), 280, 1000, 3400, 14000)
soft = moved(tone(250, 0.1) + tone(7000, 0.01), 250, 7000)
hiss = moved(tone(250, 0.1) + tone(7000, 0.2), 250, 7000)
steps = np.where(t < 3, 0.05, 0.4) * tone(500)
even = polished(steps).mean(axis=1)
apart = lambda x: level(x, 500, 3.2, 3.8) - level(x, 500, 0.5, 2.5)
words = np.random.default_rng(1).normal(size=len(t)) * 0.1 * (t % 0.5 < 0.2)
out = polished(words)
size = 2 ** 19
match = np.fft.irfft(np.conj(np.fft.rfft(words, size)) * np.fft.rfft(out.mean(axis=1), size), size)
said = np.abs(words) > 0.003
print(json.dumps({
    "mud": mud - middle, "presence": presence - middle, "air": air - middle,
    "hiss": (hiss[1] - hiss[0]) - (soft[1] - soft[0]), "even": apart(steps) - apart(even),
    "late": (int(match.argmax()) + size // 2) % size - size // 2, "apart": float(np.abs(out[:, 0] - out[:, 1]).max()),
    "level": 10 * np.log10(np.mean(out[said] ** 2) / np.mean(words[said] ** 2)), "before": float(np.abs(polished(np.where(t < 1, 0, words))[: rate]).max()),
}))
`)
        expect(heard.mud).toBeLessThan(-2)
        expect(heard.presence).toBeGreaterThan(2)
        expect(heard.air).toBeGreaterThan(1)
        // The hiss of an "s" is less loud beside its vowel, and a loud sentence is nearer to a quiet one.
        expect(heard.hiss).toBeLessThan(-5)
        expect(heard.even).toBeGreaterThan(8)
        expect(Math.abs(heard.level)).toBeLessThan(0.1)
        expect(Math.abs(heard.late)).toBeLessThan(24)
        // The room is different at the two sides, and starts with the voice.
        expect(heard.apart).toBeGreaterThan(0.005)
        expect(heard.before).toBeLessThan(0.00001)
    }, 60_000)

    it('brings a mix to the loudness that a film asks for, with a polished voice and a score, and keeps its true peak', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        const done = join(folder, 'narration.wav'), voice = join(folder, 'stills', 'voice-only.wav')
        // A score of short hits: the limiter takes a part of the gain of this mix.
        const hits = (decay: number, hum: number) => ffmpeg('-f', 'lavfi', '-i', `aevalsrc=${hum}*sin(2*PI*500*t)+0.5*sin(2*PI*900*t)*exp(-${decay}*mod(t\\,0.5)):s=48000:d=8.5`, join(folder, 'assets', 'score.wav'))
        const run = async (mix: object) => {
            await twoTakes(folder, { mix })
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return result.stdout
        }
        hits(120, 0.02)
        const score = { wav: 'assets/score.wav', level: 0 }
        expect(await run({ polish: true, loudness: -12, music: score })).not.toContain('LUFS')
        const loud = measured(done)
        expect(Math.abs(loud.lufs + 12)).toBeLessThan(0.5)
        expect(loud.peak).toBeLessThan(-1.4)
        expect(loud.peak).toBeGreaterThan(-2)
        // The polish is there beside a score: a room after the first word, with two sides that differ.
        const samples = audioSamples(voice)
        let apart = 0
        for (let i = 2.52 * 48000; i < 2.7 * 48000; i++) apart = Math.max(apart, Math.abs(samples[2 * i]! - samples[2 * i + 1]!))
        expect(apart).toBeGreaterThan(0.003)
        // A mix that misses its loudness says so.
        hits(600, 0)
        expect(await run({ loudness: -9, music: score })).toContain('and mix.loudness asks for -9')
        // With the pad, the mix is measured only for a film that asks for a loudness.
        const bell = { seed: 3, chimes: [{ at: 0.15, gain: 0.9 }] }
        expect(await run(bell)).not.toContain('LUFS')
        expect(await run({ ...bell, loudness: -16 })).toContain('and mix.loudness asks for -16')
        expect(await run({ seed: 3, effects: [], loudness: -20 })).not.toContain('LUFS')
        expect(Math.abs(measured(done).lufs + 20)).toBeLessThan(0.5)
        // FFmpeg prints the path of the sound in UTF-8, on a machine with another code page too.
        const named = join(folder, '\u00c1ngel.wav')
        await writeFile(named, await readFile(done))
        const ascii = { LC_ALL: 'C', PYTHONUTF8: '0', PYTHONCOERCECLOCALE: '0' }
        expect(audio('import sys, mix; print(mix.loudness_of(sys.argv[1]))', [named], ascii)).toBeCloseTo(measured(done).lufs, 0)
    }, 240_000)

    it('measures a score where it sounds and on its louder side, and adds no bell that the film did not ask for', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        const score = join(folder, 'assets', 'score.wav'), bed = join(folder, 'stills', 'bed-only.wav')
        const run = async (music: object, ...filter: string[]) => {
            ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=800:duration=8.5:sample_rate=48000', '-af', filter.join(','), score)
            await twoTakes(folder, { mix: { music: { wav: 'assets/score.wav', ...music } } })
            const result = narratedMix(folder)
            expect(result.status, result.stderr).toBe(0)
            return { said: result.stdout + result.stderr, level: loudness(bed, 1.7, 2.3) }
        }
        const whole = await run({ level: -20 }, 'pan=stereo|c0=c0|c1=c0')
        expect(whole.said).toContain('chimes at ;')
        expect(whole.said).not.toContain('covers the voice')
        // The same music with silence after it is as loud where it sounds.
        const short = await run({ level: -20 }, "volume='if(lt(t,3),1,0)':eval=frame", 'pan=stereo|c0=c0|c1=c0')
        expect(Math.abs(20 * Math.log10(short.level / whole.level))).toBeLessThan(0.6)
        // The level is what the film says, under the voice.
        for (const level of [-26, -21]) expect(Math.abs(Number(/gap ([\d.]+) dB/.exec((await run({ level, carve: 0, duck: 0 }, 'pan=stereo|c0=c0|c1=c0')).said)![1]) + level)).toBeLessThan(0.15)
        // Music on the right side only is measured there, and is too near to the voice.
        const right = await run({ level: -3, carve: 0, duck: 0 }, 'pan=stereo|c0=0*c0|c1=c0')
        expect(right.said).toContain('the music covers the voice')
    }, 240_000)

    it('measures a score under each beat, names the beats where it is too near, and gives advice that helps', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        const run = async (music: object, score: string, beats = 1) => {
            ffmpeg('-f', 'lavfi', '-i', `aevalsrc=${score}:s=48000:d=${beats === 1 ? 8.5 : 25.4}`, join(folder, 'assets', 'score.wav'))
            await twoTakes(folder, { mix: { music: { wav: 'assets/score.wav', ...music }, effects: [] } })
            // A last scene of more beats, with a short hold after each.
            for (const file of beats === 1 ? [] : ['script.json', 'timing.json']) {
                const written = JSON.parse(await readFile(join(folder, file), 'utf8'))
                written.scenes[1].beats = Array.from({ length: beats }, () => ({ ...written.scenes[1].beats[0], hold: 0.2 }))
                await writeFile(join(folder, file), JSON.stringify(written))
            }
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return result
        }
        // The music is quiet, and loud under one of the twelve beats of the last scene. The average of the film hides it.
        const late = await run({ level: -20.5, carve: 0 }, '0.1*sin(2*PI*800*t)*if(between(t\\,9.1\\,10.6)\\,1\\,0.05)', 12)
        const said = late.said.join('\n')
        expect(Number(/the music ([\d.]+) dB under the voice in the band/.exec(said)![1])).toBeGreaterThan(18)
        expect(said).toMatch(/ dB in close\/3, where it is nearest\..*the music covers the voice in close\/3\. Lower mix\.music\.level or raise mix\.music\.duck by [\d.]+ dB/)
        expect(late.stdout).toMatch(/1 of 13 beats .*: close\/3/)
        // What the advice says is enough, also for a level of one beat that the average hides.
        const less = Number(/mix\.music\.duck by ([\d.]+) dB/.exec(said)![1])
        expect((await run({ level: -20.5 - less, carve: 0 }, '0.1*sin(2*PI*800*t)*if(between(t\\,9.1\\,10.6)\\,1\\,0.05)', 12)).said.join('\n')).not.toContain('the music covers the voice')
        // Music that is a little too near all the time is too near, with no beat where it is much nearer.
        const steady = (await run({ level: -16, carve: 0 }, '0.1*sin(2*PI*800*t)*if(lt(t\\,3)\\,0.05\\,1)')).said.join('\n')
        expect(Number(/and ([\d.]+) dB in close\/0, where it is nearest/.exec(steady)![1])).toBeGreaterThan(11)
        expect(steady).toMatch(/the music covers the voice\. Lower mix\.music\.level/)
        // A beat of one channel counts as a beat of both.
        const right = (await run({ level: -12, carve: 0 }, '0|0.1*sin(2*PI*800*t)')).said.join('\n')
        expect(right).toContain('the music covers the voice')
        // A wide score has no middle to carve. What the advice says is enough, and not more than enough.
        const wide = '0.1*sin(2*PI*800*t)|-0.1*sin(2*PI*800*t)'
        const near = (await run({ level: -12, duck: 0 }, wide)).said.join('\n')
        expect(near).not.toContain('carve')
        const more = Number(/mix\.music\.duck by ([\d.]+) dB/.exec(near)![1])
        expect((await run({ level: -12, duck: more - 0.5 }, wide)).said.join('\n')).toContain('the music covers the voice')
        expect((await run({ level: -12, duck: more }, wide)).said.join('\n')).not.toContain('the music covers the voice')
    }, 240_000)

    it('says when a score does not have the length of the film, and cuts it with no click', async () => {
        const folder = await filmFolder()
        await mkdir(join(folder, 'assets'), { recursive: true })
        const bed = join(folder, 'stills', 'bed-only.wav')
        const run = async (seconds: number) => {
            ffmpeg('-f', 'lavfi', '-i', `aevalsrc=0.1*cos(2*PI*500*t):s=48000:d=${seconds}`, join(folder, 'assets', 'score.wav'))
            await twoTakes(folder, { mix: { music: { wav: 'assets/score.wav' }, effects: [] } })
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            const samples = audioSamples(bed), end = Math.min(samples.length / 2, Math.round(seconds * 48000))
            expect(Math.abs(samples[2 * end - 2]!)).toBeLessThan(0.002)
            return result.stdout
        }
        expect(await run(6)).toContain('the score is 6.00 s and the film is 8.50 s: the last 2.50 s have no music')
        expect(await run(12)).toContain('the score is 12.00 s and the film is 8.50 s: the score fades out')
        expect(loudness(bed, 8, 8.2) / loudness(bed, 6.2, 6.4)).toBeLessThan(0.6)
        // One that was made to the length of the film keeps its own end, also when it is some samples longer.
        for (const seconds of [8.5, 8.51]) {
            expect(await run(seconds)).not.toContain('the score is')
            expect(loudness(bed, 8.3, 8.48) / loudness(bed, 7.9, 8.1)).toBeGreaterThan(0.95)
        }
    }, 240_000)

    it('lets the voice come before the score, and stops for takes with no sound', async () => {
        const folder = await filmFolder()
        await twoTakes(folder, { mix: { music: { wav: 'assets/score.wav' } } })
        const state = plain('verify', folder, '--step', 'build', '--json')
        expect(state.status, state.stderr).toBe(0)
        await mkdir(join(folder, 'assets'), { recursive: true })
        ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=800:duration=8.5:sample_rate=48000', join(folder, 'assets', 'score.wav'))
        for (const take of ['a', 'b']) ffmpeg('-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '1', join(folder, 'audio', `${take}.wav`))
        const silent = tool('mix', folder)
        expect(silent.status).not.toBe(0)
        expect(silent.said.join('\n') + silent.stderr).toContain('no take has a sound')
    }, 180_000)

    it('rejects a score that it cannot play, and the settings of the pad beside it', async () => {
        const folder = await filmFolder()
        await twoTakes(folder)
        await mkdir(join(folder, 'assets'), { recursive: true })
        ffmpeg('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', '2', join(folder, 'assets', 'quiet.wav'))
        ffmpeg('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=5.1', '-t', '2', join(folder, 'assets', 'surround.wav'))
        const invalid: [Record<string, unknown>, string][] = [
            [{ music: { level: -20 } }, 'mix.music.wav: is missing'],
            [{ music: { wav: 'assets/none.wav' } }, 'cannot read mix WAV assets/none.wav: No such file or directory. Save a WAV there'],
            [{ music: { wav: 'assets/quiet.wav' } }, 'the WAV is silent'],
            [{ music: { wav: 'assets/surround.wav' } }, 'give a nonempty mono or stereo WAV'],
            [{ music: { wav: 'assets/quiet.wav', level: 3 } }, 'mix.music.level'],
            [{ music: { wav: 'assets/quiet.wav', carve: -2 } }, 'mix.music.carve'],
            [{ music: { wav: 'assets/quiet.wav', duck: 40 } }, 'mix.music.duck'],
            [{ music: { wav: 'assets/quiet.wav', attack: 0 } }, 'mix.music.attack'],
            [{ music: { wav: 'assets/quiet.wav', minPause: -1 } }, 'mix.music.minPause'],
            [{ music: { wav: 'assets/quiet.wav', hold: 2 } }, 'mix.music.hold: unknown key. The keys are: attack, carve, duck, level, minPause, release, wav'],
            [{ music: { wav: 'assets/quiet.wav', loop: true } }, 'mix.music.loop'],
            [{ music: { wav: 'assets/quiet.wav' }, seed: 3 }, 'mix.seed: shapes the pad'],
            [{ music: { wav: 'assets/quiet.wav' }, swells: [] }, 'mix.swells: shapes the pad'],
            [{ polish: 'yes' }, 'mix.polish'],
            [{ loudness: 3 }, 'mix.loudness'],
        ]
        for (const [mix, message] of invalid) {
            await writeFile(join(folder, 'film.json'), JSON.stringify({ mix }))
            const result = tool('mix', folder)
            expect(result.status, message).not.toBe(0)
            expect(result.said.join('\n') + result.stderr).toContain(message)
        }
    }, 180_000)

    it('keeps named gains, short cutoffs, and film-end fades local to each clip', async () => {
        const folder = await filmFolder()
        await twoTakes(folder)
        const mixWith = async (effects: unknown[]) => {
            await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { seed: 3, swells: [], effects } }))
            const result = tool('mix', folder)
            expect(result.status, result.stderr).toBe(0)
            return audioSamples(join(folder, 'stills', 'mix-raw.wav'))
        }
        const baseline = await mixWith([])
        const resolve = { sound: 'resolve', at: 2.7, gain: 0.04, until: { scene: 'close', offset: -0.75 } }
        const one = await mixWith([resolve])
        const overlap = await mixWith([resolve, { sound: 'slide', at: 2.8, gain: 0.03, until: { at: 2.84 } }])
        expect(differencePeak(overlap, one, 2.8, 2.84)).toBeGreaterThan(0.0001)
        expect(differencePeak(overlap, one, 2.84, 8.5)).toBe(0)
        expect(differencePeak(one, baseline, 0, 2.7)).toBe(0)
        expect(differencePeak(one, baseline, 3.25, 8.5)).toBe(0)
        const soft = await mixWith([{ sound: 'tap', scene: 'hook', word: 'It', last: true, offset: 3.8, gain: 0.02 }])
        const louder = await mixWith([{ sound: 'tap', at: 6, gain: 0.04 }])
        expect(differencePeak(louder, baseline, 6, 6.2) / differencePeak(soft, baseline, 6, 6.2)).toBeCloseTo(2, 4)
        const shifted = await mixWith([{ sound: 'tap', at: 7, gain: 0.02 }])
        let localError = 0
        for (let i = 0; i < 0.2 * 48000 * 2; i++) {
            const a = 6 * 48000 * 2 + i, b = 7 * 48000 * 2 + i
            localError = Math.max(localError, Math.abs((soft[a]! - baseline[a]!) - (shifted[b]! - baseline[b]!)))
        }
        expect(localError).toBeLessThan(0.000001)
        const clipped = await mixWith([{ sound: 'resolve', at: 8.45, until: { at: 9 } }])
        expect(clipped.length).toBe(baseline.length)
        expect(differencePeak(clipped, baseline, 8.45, 8.49)).toBeGreaterThan(0.005)
        expect(Math.abs(clipped.at(-2)! - baseline.at(-2)!)).toBeLessThan(0.000001)
        expect(await mixWith([{ sound: 'tap', at: 6, until: { at: 6 + 1 / 96000 } }])).toEqual(baseline)
    }, 240_000)

    it('rejects invalid clips and unresolved or out-of-film anchors through the public CLI', async () => {
        const folder = await filmFolder()
        await twoTakes(folder)
        await writeFile(join(folder, 'broken.wav'), 'not a sound file')
        const invalid: [Record<string, unknown>, string][] = [
            [{ wav: 'broken.wav', at: 1 }, 'mix.effects[0].wav (broken.wav)'],
            [{ sound: 'unknown', at: 1 }, 'mix.effects[0].sound'],
            [{ sound: 'tap', at: 8.5 }, 'Give a time inside the film'],
            [{ sound: 'tap', scene: 'missing' }, 'the film has no scene "missing"'],
            [{ sound: 'tap', scene: 'hook', word: 'never' }, 'the voice does not say "never"'],
            [{ sound: 'tap', at: 1, until: { at: 0.5 } }, 'Give an until time after the start'],
        ]
        for (const [effect, message] of invalid) {
            await writeFile(join(folder, 'film.json'), JSON.stringify({ mix: { effects: [effect] } }))
            const result = narratedMix(folder)
            expect(result.status, result.stderr).not.toBe(0)
            expect(result.stderr).toContain(message)
            expect(result.stderr).not.toContain('Traceback')
            expect(existsSync(join(folder, 'narration.wav'))).toBe(false)
            expect(existsSync(join(folder, 'audio', 'mix.json'))).toBe(false)
        }
    }, 240_000)
})
