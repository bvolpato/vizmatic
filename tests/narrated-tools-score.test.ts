import { spawnSync } from 'child_process'
import { existsSync } from 'fs'
import { mkdir, readFile, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { audioSamples, bare, ffmpeg, filmFolder, loudness, plain, ready, SCRIPT, TIMING, tool, twoTakes } from './narrated-tools-support'

const FILM = { output: 'Tiny-Film', mix: { music: { wav: 'assets/score.wav' }, effects: [] } }
type Timing = typeof TIMING & { wait?: number; scenes: { beats: { hold: number; wait?: number }[] }[] }
const timingOf = async (folder: string) => JSON.parse(await readFile(join(folder, 'timing.json'), 'utf8')) as Timing
const planned = (folder: string, plan: unknown) => writeFile(join(folder, 'score.json'), JSON.stringify(plan))
const state = (folder: string) => JSON.parse(plain('verify', folder, '--step', 'build', '--json').stdout)

/** The time of a word in the film, from the holds of a timing. */
function wordAt(timing: Timing, scene: number, word: number): number {
    let now = timing.lead
    for (const [at, own] of timing.scenes.entries()) {
        if (at === scene) return now + own.beats[0]!.words[word]!.start
        for (const beat of own.beats) now += beat.duration + beat.hold
        now += timing.gap
    }
    throw new Error('no scene')
}
const offBeat = (time: number, step: number) => Math.abs(time / step - Math.round(time / step)) * step

/** Run a piece of Python with the plan modules, which need no package, and read the JSON that it prints. */
function python(code: string, ...args: string[]) {
    const result = bare(['-c', `import sys, json\n${code}`, ...args])
    expect(result.status, result.stderr).toBe(0)
    return JSON.parse(result.stdout)
}

/** A timing with one scene. Each take is [length, hold, the time of each word]. */
const takes = (...beats: [number, number, Record<string, number>][]) => ({
    intro: 0, lead: 1, gap: 0.4, tail: 4,
    scenes: [{ id: 'one', beats: beats.map(([duration, hold, words]) => ({ duration, hold, words: Object.entries(words).map(([text, start]) => ({ text, start, end: start + 0.2 })) })) }],
})
const align = (base: unknown, plan: unknown) => python(`
import tempo
score = tempo.align(json.loads(sys.argv[1]), json.loads(sys.argv[2]))
show = lambda place: place and [place.spoken, place.beat, place.wait]
print(json.dumps({"timing": score.timing, "sections": [show(s) for s in score.sections], "moments": [show(m) for m in score.moments], "problems": [": ".join(p) for p in score.problems]}))`, JSON.stringify(base), JSON.stringify(plan))

/** The notes of a plan over a timing: the sections, the notes of each, and where the voice speaks. */
const composed = (base: unknown, plan: unknown, seed = 5) => python(`
import tempo, compose, film
base, given = json.loads(sys.argv[1]), json.loads(sys.argv[2])
score, plan = tempo.align(base, given), tempo.filled(given, base["scenes"])
line = film.place(score.timing)
sections, notes, speech = compose.compose(plan, score, line, int(sys.argv[3]))
print(json.dumps({"total": line.total, "phrases": speech.phrases, "sections": [[s.start, s.end, [c.name for _, _, c in s.slots], list(s.lead_in)] for s in sections],
    "notes": [[[n.part, n.at, n.seconds, n.note, n.level] for n in own] for own in notes]}))`, JSON.stringify(base), JSON.stringify(plan), String(seed)) as {
    total: number; phrases: [number, number][]; sections: [number, number, string[], string[]][]; notes: [string, number, number, number, number][][]
}

describe.skipIf(!ready)('narration tools: the beat of a score', () => {
    it('puts a word on the beat by the silence before its take, and starts from the holds of the author each time', async () => {
        const folder = await filmFolder()
        await twoTakes(folder, FILM)
        const script = await readFile(join(folder, 'script.json'), 'utf8')
        await planned(folder, { tempo: 96, moments: [{ scene: 'hook', word: 'run' }, { scene: 'close', word: 'plan' }] })
        // Before the score step, the steps that read the timing stop and name it. The voice is current.
        expect(plain('verify', folder, '--step', 'check').said.join('\n')).toContain('timing.json: the beat: does not have the beat of score.json, which changed after it. Run: vizmatic narrated score')
        expect(state(folder)).toMatchObject({ voice: { current: true }, score: { current: false, moves: true } })
        const first = tool('score', folder)
        expect(first.status, first.stderr).toBe(0)
        const timing = await timingOf(folder)
        expect(offBeat(wordAt(timing, 0, 2), 60 / 96)).toBeLessThan(0.001)
        expect(offBeat(wordAt(timing, 1, 2), 60 / 96)).toBeLessThan(0.001)
        // The report says how far each one moved.
        expect(first.stdout).toMatch(/hook\/0 "run"\s+on the beat, \+0\.\d+ s of silence/)
        expect(await readFile(join(folder, 'script.json'), 'utf8')).toBe(script)
        expect(plain('verify', folder, '--step', 'check').status).toBe(0)
        expect(state(folder)).toMatchObject({ voice: { current: true }, score: { current: true, moves: false } })
        // A second run leaves both files as they are.
        const [before, sound] = [await readFile(join(folder, 'timing.json'), 'utf8'), await readFile(join(folder, 'assets', 'score.wav'))]
        const again = tool('score', folder)
        expect(again.said.join('\n')).toContain('so it is left as it is')
        expect(await readFile(join(folder, 'timing.json'), 'utf8')).toBe(before)
        expect((await readFile(join(folder, 'assets', 'score.wav'))).equals(sound)).toBe(true)
        // Another tempo and back is the timing of the first run: nothing adds up.
        await planned(folder, { tempo: 130, moments: [{ scene: 'hook', word: 'run' }, { scene: 'close', word: 'plan' }] })
        expect(tool('score', folder).status).toBe(0)
        expect(await readFile(join(folder, 'timing.json'), 'utf8')).not.toBe(before)
        await planned(folder, { tempo: 96, moments: [{ scene: 'hook', word: 'run' }, { scene: 'close', word: 'plan' }] })
        expect(tool('score', folder).status).toBe(0)
        expect(await readFile(join(folder, 'timing.json'), 'utf8')).toBe(before)
        expect((await readFile(join(folder, 'assets', 'score.wav'))).equals(sound)).toBe(true)
        // Without the plan, the silence belongs to nobody, and the voice step takes it out.
        await rm(join(folder, 'score.json'))
        expect(state(folder).voice).toEqual({ current: false, why: 'timing.json has the silence of a score.json, and there is none now' })
        expect(state(folder)).not.toHaveProperty('score')
    }, 240_000)

    it('writes the silence of the plan in a draft too, and leaves the timing of a film with no plan as it is', async () => {
        const folder = await filmFolder()
        await twoTakes(folder, FILM)
        await rm(join(folder, 'timing.json'))
        expect(tool('draft', folder).status).toBe(0)
        const without = await timingOf(folder)
        expect(JSON.stringify(without)).not.toContain('wait')
        expect(without.lead).toBe(1.5)
        await planned(folder, { tempo: 90, moments: [{ scene: 'close', word: 'plan' }] })
        expect(tool('draft', folder).status).toBe(0)
        expect(offBeat(wordAt(await timingOf(folder), 1, 2), 60 / 90)).toBeLessThan(0.001)
        expect(plain('verify', folder, '--step', 'check').status).toBe(0)
    }, 120_000)

    it('puts a section that names a word on the beat, starts the first one with the film, and counts a bar from the start of a section', () => {
        const base = takes([2, 0.5, { go: 0.33 }], [2, 0.5, { now: 0.41 }], [2, 0.5, { last: 0.9 }])
        const { sections, moments, timing, problems } = align(base, { tempo: 120, sections: [{ scene: 'one' }, { scene: 'one', beat: 1, word: 'now' }], moments: [{ scene: 'one', beat: 2, word: 'last', grid: 'bar' }] })
        expect(problems).toEqual([])
        // The first take is where the author put it: the music starts with the film.
        expect(timing.lead).toBe(1)
        expect(sections[0][1]).toBe(0)
        expect(sections[1]).toEqual([4, 8, expect.closeTo(0.09, 5)])
        expect(timing.scenes[0].beats[0]).toMatchObject({ hold: 0.59, wait: 0.09 })
        // The bars of the second section start at its first beat: 8, 12, 16.
        expect((moments[0][1] - 8) % 4).toBe(0)
        expect(moments[0][0]).toBeCloseTo(moments[0][1] * 0.5, 3)
    })

    it('says which moment cannot reach the grid, and why', () => {
        const base = takes([4, 0.5, { go: 0.3, stop: 1.17 }], [2, 0.5, { now: 0.41 }])
        const both = align(base, { tempo: 120, moments: [{ scene: 'one', word: 'go' }, { scene: 'one', word: 'stop' }] })
        expect(both.problems).toEqual([expect.stringMatching(/^moments\[1\]: one\/0 "stop" cannot reach the grid: moments\[0\] is in the same take.*"grid": "none"/)])
        // A word that is on the grid with the first one needs no silence of its own, and an accent with no grid moves nothing.
        expect(align(takes([4, 0.5, { go: 0.3, stop: 1.3 }]), { tempo: 120, moments: [{ scene: 'one', word: 'go' }, { scene: 'one', word: 'stop' }] }).problems).toEqual([])
        expect(align(base, { tempo: 120, moments: [{ scene: 'one', word: 'go' }, { scene: 'one', word: 'stop', grid: 'none' }] }).problems).toEqual([])
        const far = align(base, { tempo: 50, most: 1, moments: [{ scene: 'one', beat: 1, word: 'now', grid: 'bar' }] })
        expect(far.problems[0]).toMatch(/^moments\[0\]: one\/1 "now" needs \d\.\d\d s of silence before its take to reach the next bar, and "most" allows 1 s/)
        const late = align(base, { sections: [{ scene: 'one', beat: 1 }, { scene: 'one' }] })
        expect(late.problems.join('\n')).toMatch(/sections\[1\]: starts at .* so the two overlap: Give the sections in the order of the film/)
        const ends = align(base, { sections: [{ scene: 'one', until: { scene: 'one', beat: 1, edge: 'end' } }, { scene: 'one', beat: 1 }] })
        expect(ends.problems.join('\n')).toMatch(/sections\[0\].until: is at .* so the two overlap/)
        expect(align(base, { moments: [{ scene: 'one', word: 'gone' }] }).problems[0]).toContain('the voice does not say "gone"')
    })

    it('checks a plan before any step: each mistake is one line that says what to do', async () => {
        const folder = await filmFolder()
        await twoTakes(folder, FILM)
        const invalid: [unknown, string][] = [
            [{ sections: [{ scene: 'outro' }] }, 'score.json: sections[0].scene: the script has no scene "outro". The scenes are: hook, close'],
            [{ sections: [{ scene: 'hook', beat: 3 }] }, 'score.json: sections[0].beat: the scene "hook" has 1 beats, and 3 is not one of them'],
            [{ moments: [{ scene: 'close', word: 'never' }] }, 'score.json: moments[0].word: the beat close/0 does not say "never". It says: "Have a plan."'],
            [{ moments: [{ scene: 'hook', word: 'Will' }] }, 'score.json: moments[0].word: the beat hook/0 says "Will" 2 times. Add "nth"'],
            [{ moments: [{ scene: 'hook', word: 'Will', nth: 4 }] }, 'score.json: moments[0].nth'],
            [{ moments: [{ scene: 'hook', grid: 'half' }] }, 'score.json: moments[0].grid: "half" is not a grid. Give "beat", "bar", or "none"'],
            [{ moments: [{ scene: 'hook', accent: 'boom' }] }, 'score.json: moments[0].accent: "boom" is not an accent'],
            [{ sections: [{ scene: 'hook', chords: 'D Hm' }] }, 'score.json: sections[0].chords: "Hm" is not a chord. Give names such as D, F#m7'],
            [{ sections: [{ scene: 'hook', chords: [] }] }, 'score.json: sections[0].chords: has no chord'],
            [{ sections: [{ scene: 'hook', mood: 'sad' }] }, 'score.json: sections[0].mood: "sad" is not a mood. The moods are: calm,'],
            [{ sections: [{ scene: 'hook', energy: 2 }] }, 'score.json: sections[0].energy: 2 is not an energy'],
            [{ sections: [{ scene: 'hook', instruments: ['pad', 'kazoo'] }] }, 'score.json: sections[0].instruments: "kazoo" is not an instrument'],
            [{ sections: [{ scene: 'hook', into: 'boom' }] }, 'score.json: sections[0].into: "boom" is not a way into a section'],
            [{ sections: [{ scene: 'hook', until: { scene: 'close', word: 'never' } }] }, 'score.json: sections[0].until.word'],
            [{ sections: [{ scene: 'hook', drums: true }] }, 'score.json: sections[0].drums: unknown key'],
            [{ sections: [] }, 'score.json: sections: is empty'],
            [{ tempo: 400 }, 'score.json: tempo: 400 is not a tempo. Give beats in one minute, from 40 to 200'],
            [{ meter: 5 }, 'score.json: meter: 5 beats in a bar cannot be composed. Give 4, or 3 for a waltz'],
            [{ key: 'H major' }, 'score.json: key: "H major". Is not a key. Give a note and its mode'],
            [{ seed: -1 }, 'score.json: seed: -1 is not a seed'],
        ]
        for (const [plan, message] of invalid) {
            await planned(folder, plan)
            const checked = plain('verify', folder, '--step', 'build')
            expect(checked.status, message).not.toBe(0)
            expect(checked.said.join('\n')).toContain(message)
            expect(checked.stderr).not.toContain('Traceback')
        }
        // A plan with no WAV to write to.
        await planned(folder, { mood: 'calm' })
        await writeFile(join(folder, 'film.json'), JSON.stringify({ output: 'Tiny-Film' }))
        expect(plain('verify', folder, '--step', 'build').said.join('\n')).toContain('film.json: mix.music: is missing, and score.json composes the score of this film')
        await rm(join(folder, 'score.json'))
        expect(plain('verify', folder, '--step', 'score').said.join('\n')).toContain('score.json: the file: is missing')
    }, 120_000)
})

describe.skipIf(!ready)('narration tools: the notes of a score', () => {
    // Two sentences with a pause of 0.9 seconds, then a pause of 6 seconds, then one more sentence.
    const base = takes([4, 0.9, { one: 0, two: 1, three: 2, four: 3, five: 3.7 }], [4, 6, { one: 0, two: 1, three: 2, four: 3, five: 3.7 }], [4, 1, { one: 0, two: 1, three: 2, four: 3, end: 3.7 }])

    it('plays on the grid, and no tune under the voice', () => {
        for (const [meter, tempo] of [[4, 120], [3, 90]] as const) {
            const { notes, phrases } = composed(base, { tempo, meter, key: meter === 3 ? 'F# minor' : 'D major', sections: [{ scene: 'one', mood: 'triumph', energy: 0.9 }] })
            const played = notes.flat()
            const steady = played.filter(([part]) => ['kick', 'clap', 'hats', 'bass', 'pluck', 'spiccato', 'toms', 'taiko'].includes(part))
            expect(steady.length).toBeGreaterThan(100)
            for (const [part, at] of steady) expect(offBeat(at, 60 / tempo / 4), `${part} at ${at}`).toBeLessThan(0.02)
            // A player is never on the beat to the sample.
            expect(new Set(played.filter(([part]) => part === 'hats').map(([, at]) => at.toFixed(5))).size).toBeGreaterThan(20)
            expect(steady.some(([part, at]) => part === 'hats' && offBeat(at, 60 / tempo / 4) > 0.0005)).toBe(true)
            const tune = played.filter(([part]) => part === 'lead')
            expect(tune.length).toBeGreaterThan(3)
            for (const [, at, seconds] of tune) for (const [a, b] of phrases) expect(at + seconds < a + 0.05 || at > b - 0.05, `a tune at ${at}`).toBe(true)
        }
    })

    it('takes a pause between two sentences as speech, so no part comes and goes there', () => {
        const { phrases } = composed(base, { tempo: 120 })
        expect(phrases).toHaveLength(2)
        for (const mood of ['calm', 'intimate', 'wonder', 'tense', 'drive', 'triumph']) {
            const { notes } = composed(base, { tempo: 120, sections: [{ scene: 'one', mood }] })
            // The notes that start in the short pause are no more than the notes of the same length of speech around it.
            const started = (from: number, to: number) => notes.flat().filter(([part, at]) => !['riser', 'reverse'].includes(part) && at >= from && at < to).length
            const inside = started(5, 5.9), around = Math.max(started(4, 4.9), started(6, 6.9), started(3, 3.9), started(7, 7.9))
            expect(inside, mood).toBeLessThanOrEqual(around + 3)
        }
    })

    it('moves the voices of a pad by small steps, and holds a note that two chords share', () => {
        const { notes } = composed(base, { tempo: 120, key: 'D major', sections: [{ scene: 'one', mood: 'drive', energy: 0.5, chords: 'D Bm G A', instruments: ['pad'] }] })
        const pad = notes[0]!.filter(([part, , , note]) => part === 'pad' && note >= 52)
        expect(pad.some(([, , seconds]) => seconds > 3)).toBe(true)
        const tops = [...new Set(pad.map(([, at]) => at))].sort((a, b) => a - b).map((at) => Math.max(...pad.filter(([, from, seconds]) => from <= at + 0.01 && from + seconds > at + 0.1).map(([, , , note]) => note)))
        for (let i = 1; i < tops.length; i++) expect(Math.abs(tops[i]! - tops[i - 1]!)).toBeLessThanOrEqual(5)
    })

    it('reads chords by name, by numeral and by progression, and ends at home', () => {
        const chordsOf = (chords: unknown, key = 'D major') => composed(base, { tempo: 120, key, sections: [{ scene: 'one', chords, mood: 'drive' }, { scene: 'one', beat: 2, mood: 'calm' }] }).sections[0]![2]
        expect(chordsOf('D A/C# Bm7 Gmaj7').slice(0, 4)).toEqual(['D', 'A/C#', 'Bm7', 'Gmaj7'])
        expect(chordsOf('anthem').slice(0, 4)).toEqual(['D', 'A', 'Bm', 'G'])
        expect(chordsOf(['vi', 'IVmaj7', 'bVII']).slice(0, 3)).toEqual(['Bm', 'Gmaj7', 'C'])
        expect(chordsOf('i VI III VII', 'A minor').slice(0, 4)).toEqual(['Am', 'F', 'C', 'G'])
        const { sections, notes, total } = composed(base, { tempo: 120, key: 'D major', mood: 'wonder' })
        // The last chord starts after the last word, has time to ring, and is D.
        const end = sections[0]![1] / 2
        expect(end).toBeLessThan(total - 1.4)
        const last = notes[0]!.filter(([part, at]) => ['pad', 'sub', 'keys'].includes(part) && Math.abs(at - end) < 0.1).map(([, , , note]) => note % 12)
        expect(last.length).toBeGreaterThan(4)
        for (const note of last) expect([2, 6, 9]).toContain(note)
        // The chord before it is another one, so that the end is a step home.
        expect(sections[0]![2].at(-1)).not.toMatch(/^D/)
    })

    it('leads into a stronger section, plays what a section names, and keeps the notes of the other sections when one changes', () => {
        const plan = (second: object) => ({ tempo: 120, sections: [{ scene: 'one', mood: 'tense', energy: 0.3 }, { scene: 'one', beat: 1, mood: 'triumph', energy: 0.9 }, { scene: 'one', beat: 2, ...second }] })
        const a = composed(base, plan({ mood: 'calm' }))
        expect(a.sections[1]![3]).toEqual(expect.arrayContaining(['riser', 'impact']))
        // The parts stop before the blow, and the riser ends on it.
        const blow = a.sections[1]![0] / 2
        expect(a.notes[0]!.filter(([part, at]) => ['kick', 'tick', 'bass'].includes(part) && at > blow - 0.45)).toEqual([])
        const riser = a.notes[1]!.find(([part]) => part === 'riser')!
        expect(riser[1] + riser[2]).toBeCloseTo(blow, 5)
        const b = composed(base, plan({ mood: 'drive', energy: 0.2, instruments: ['pad', 'kick'], into: 'none' }))
        expect(new Set(b.notes[2]!.map(([part]) => part).filter((part) => !['crash', 'impact', 'sub'].includes(part)))).toEqual(new Set(['pad', 'kick']))
        expect(b.sections[2]![3]).toEqual([])
        expect(b.notes[1]).toEqual(a.notes[1])
        // Another seed is another piece of music.
        expect(composed(base, plan({ mood: 'calm' }), 6).notes[1]).not.toEqual(a.notes[1])
    })
})

describe.skipIf(!ready)('narration tools: the sound of a score', () => {
    const script = { ...SCRIPT, timeline: { ...SCRIPT.timeline, tail: 4 }, scenes: [{ ...SCRIPT.scenes[0]!, beats: [{ say: 'Will it run? Will it?', hold: 6 }] }, { ...SCRIPT.scenes[1]!, beats: [{ say: 'Have a plan.', hold: 3 }] }] }
    const timing = { ...TIMING, tail: 4, scenes: [{ ...TIMING.scenes[0]!, beats: [{ ...TIMING.scenes[0]!.beats[0]!, hold: 6 }] }, { ...TIMING.scenes[1]!, beats: [{ ...TIMING.scenes[1]!.beats[0]!, hold: 3 }] }] }
    const film = async (plan: unknown) => {
        const folder = await filmFolder()
        await twoTakes(folder, FILM)
        await writeFile(join(folder, 'script.json'), JSON.stringify(script))
        await writeFile(join(folder, 'timing.json'), JSON.stringify(timing))
        await planned(folder, plan)
        return folder
    }
    const decibels = (value: number) => 20 * Math.log10(value)

    it('writes a stereo WAV as long as the film, with a true peak under -1 dB, a level for each energy, kicks on the beat, and an end that is silent', async () => {
        const folder = await film({ tempo: 120, sections: [{ scene: 'hook', mood: 'calm', energy: 0.2 }, { scene: 'close', mood: 'triumph', energy: 0.8, instruments: ['kick'], into: 'none' }] })
        const result = tool('score', folder)
        expect(result.status, result.stderr).toBe(0)
        const wav = join(folder, 'assets', 'score.wav')
        const after = await timingOf(folder)
        const total = after.lead + after.scenes.reduce((sum, scene) => sum + scene.beats.reduce((own, beat) => own + beat.duration + beat.hold, 0) + after.gap, 0) + after.tail
        const samples = audioSamples(wav)
        expect(samples.length / 2 / 48000).toBeCloseTo(total, 3)
        expect(samples.every(Number.isFinite)).toBe(true)
        const said = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
        expect(Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(said.slice(said.lastIndexOf('Summary')))![1])).toBeLessThan(-1)
        const start = after.lead + after.scenes[0]!.beats[0]!.duration + after.scenes[0]!.beats[0]!.hold + after.gap
        expect(decibels(loudness(wav, start + 0.5, start + 3)) - decibels(loudness(wav, start - 5, start - 2))).toBeGreaterThan(8)
        expect(Math.max(...samples.slice(-960).map(Math.abs))).toBeLessThan(0.003)
        // The last section plays its kicks alone, at 120 beats in one minute: the sound is at the start of each beat.
        const power = (from: number) => { let sum = 0; for (let i = Math.round(from * 48000) * 2; i < Math.round((from + 0.06) * 48000) * 2; i++) sum += samples[i]! ** 2; return sum }
        const bar = Math.ceil((start + 2) * 2) / 2
        for (const beat of [0, 0.5, 1]) expect(power(bar + beat)).toBeGreaterThan(5 * power(bar + beat + 0.36))
    }, 240_000)

    it('keeps its level between two sentences', async () => {
        const folder = await film({ tempo: 100, mood: 'calm' })
        // The hook says its words two times, with a pause of 0.9 seconds between them.
        const beat = timing.scenes[0]!.beats[0]!
        const double = { ...timing, scenes: [{ ...timing.scenes[0]!, beats: [{ ...beat, hold: 0.9 }, { ...beat, hold: 6 }] }, timing.scenes[1]!] }
        await writeFile(join(folder, 'script.json'), JSON.stringify({ ...script, scenes: [{ ...script.scenes[0]!, beats: [{ say: beat.say, hold: 0.9 }, { say: beat.say, hold: 6 }] }, script.scenes[1]!] }))
        await writeFile(join(folder, 'timing.json'), JSON.stringify(double))
        const result = tool('score', folder)
        expect(result.status, result.stderr).toBe(0)
        const wav = join(folder, 'assets', 'score.wav')
        // The first words end at 2.4, and the second start at 3.5.
        const pause = decibels(loudness(wav, 2.45, 3.4)), around = (decibels(loudness(wav, 1.5, 2.4)) + decibels(loudness(wav, 3.5, 4.4))) / 2
        expect(Math.abs(pause - around)).toBeLessThan(3)
    }, 240_000)

    it('does not mix a score of another timing, and does not write over a WAV that is not its own', async () => {
        const folder = await film({ tempo: 110, mood: 'intimate' })
        expect(tool('mix', folder).said.join('\n')).toContain('timing.json: the beat: does not have the beat of score.json')
        expect(tool('score', folder).status).toBe(0)
        const mixed = tool('mix', folder)
        expect(mixed.status, mixed.stderr).toBe(0)
        // The plan asks for other music with the same beat: the timing is right, and the WAV is not.
        await planned(folder, { tempo: 110, mood: 'wonder' })
        const stale = tool('mix', folder)
        expect(stale.status).not.toBe(0)
        expect(stale.said.join('\n')).toContain('assets/score.wav is not the score of this film: the timing or score.json changed after the last score. Compose it first: vizmatic narrated score')
        expect(state(folder).score).toMatchObject({ current: false, moves: false })
        // Somebody put a WAV of their own there.
        ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=1:sample_rate=48000', join(folder, 'assets', 'score.wav'))
        const own = await readFile(join(folder, 'assets', 'score.wav'))
        const refused = tool('score', folder)
        expect(refused.status).not.toBe(0)
        expect(refused.said.join('\n')).toContain('it is not a file that the score step wrote, so it is left as it is')
        expect((await readFile(join(folder, 'assets', 'score.wav'))).equals(own)).toBe(true)
        await rm(join(folder, 'assets'), { recursive: true })
        await mkdir(join(folder, 'assets'))
        expect(tool('score', folder).status).toBe(0)
        expect(existsSync(join(folder, 'assets', 'score.wav'))).toBe(true)
        expect(tool('mix', folder).status).toBe(0)
    }, 240_000)
})
