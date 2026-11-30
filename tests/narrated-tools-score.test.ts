import { spawnSync } from 'child_process'
import { existsSync } from 'fs'
import { copyFile, readFile, rm, writeFile } from 'fs/promises'
import { join } from 'path'
import { describe, expect, it } from 'vitest'
import { audio, audioSamples, bare, ffmpeg, filmFolder, loudness, plain, ready, record, SCRIPT, TIMING, tinyMovie, tool, twoTakes } from './narrated-tools-support'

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
import harmony
tonic, scale = harmony.key_of(plan["key"])
print(json.dumps({"total": line.total, "phrases": speech.phrases, "scale": [(tonic + step) % 12 for step in scale],
    "sections": [[s.start, s.end, [c.name for _, _, c in s.slots], list(s.lead_in)] for s in sections], "energies": [s.energy[0] for s in sections],
    "slots": [[[at, beats, [*c.notes, c.bass]] for at, beats, c in s.slots] for s in sections],
    "notes": [[[n.part, n.at, n.seconds, n.note, n.level] for n in own] for own in notes]}))`, JSON.stringify(base), JSON.stringify(plan), String(seed)) as {
    total: number; phrases: [number, number][]; scale: number[]; energies: number[]; sections: [number, number, string[], string[]][]; slots: [number, number, number[]][][]; notes: [string, number, number, number, number][][]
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

    it('writes the silence of the plan with the voice, and composes again when the voice only starts later', async () => {
        const folder = await filmFolder()
        await twoTakes(folder, FILM)
        // The takes of the script are on the disk, so the step loads no voice model.
        const names = python(`
import voice, checks
print(json.dumps([voice.take_key(checks.voice_of({}), say) for say in json.loads(sys.argv[1])]))`, JSON.stringify(SCRIPT.scenes.map((scene) => scene.beats[0]!.say))) as string[]
        for (const [at, scene] of TIMING.scenes.entries()) {
            const take = scene.beats[0]!, name = `${scene.id}-0-${names[at]}`
            await copyFile(join(folder, 'audio', take.wav), join(folder, 'audio', `${name}.wav`))
            await writeFile(join(folder, 'audio', `${name}.json`), JSON.stringify({ words: take.words, duration: take.duration }))
        }
        await planned(folder, { tempo: 90, moments: [{ scene: 'close', word: 'plan' }] })
        const spoken = plain('voice', folder)
        expect(spoken.status, spoken.stderr).toBe(0)
        expect(spoken.said.join('\n')).toContain('Next: vizmatic narrated score')
        expect(offBeat(wordAt(await timingOf(folder), 1, 2), 60 / 90)).toBeLessThan(0.001)
        expect(tool('score', folder).status).toBe(0)
        expect(state(folder).score).toMatchObject({ current: true })
        // Two beats more before the first word: the silence of the plan is the same, and the music is not.
        await writeFile(join(folder, 'script.json'), JSON.stringify({ ...SCRIPT, timeline: { ...SCRIPT.timeline, pause: 0.5 + 120 / 90 } }))
        expect(plain('voice', folder).status).toBe(0)
        expect(state(folder).score).toMatchObject({ current: false, moves: false, why: 'the timing or score.json changed after the last score' })
    }, 120_000)

    it('puts a section that names a word on the beat, starts the first one with the film, and counts a bar from the start of a section', () => {
        const base = takes([2, 1, { go: 0.33 }], [2, 0.5, { now: 0.41 }], [2, 0.5, { last: 0.9 }])
        const { sections, moments, timing, problems } = align(base, { tempo: 120, sections: [{ scene: 'one' }, { scene: 'one', beat: 1, word: 'now' }], moments: [{ scene: 'one', beat: 2, word: 'last', grid: 'bar' }] })
        expect(problems).toEqual([])
        // The first take is where the author put it: the music starts with the film.
        expect(timing.lead).toBe(1)
        expect(sections[0][1]).toBe(0)
        expect(sections[1]).toEqual([4.5, 9, expect.closeTo(0.09, 5)])
        expect(timing.scenes[0].beats[0]).toMatchObject({ hold: 1.09, wait: 0.09 })
        // The bars of the second section start at its first beat: 9, 13, 17. They are not the bars of the film.
        expect((moments[0][1] - 9) % 4).toBe(0)
        expect(moments[0][0]).toBeCloseTo(moments[0][1] * 0.5, 3)
    })

    it('says which moment cannot reach the grid, and why', () => {
        const base = takes([4, 0.5, { go: 0.3, stop: 1.17 }], [2, 0.5, { now: 0.41 }])
        const both = align(base, { tempo: 120, moments: [{ scene: 'one', word: 'go' }, { scene: 'one', word: 'stop' }] })
        expect(both.problems).toEqual([expect.stringMatching(/^moments\[1\]: one\/0 "stop" cannot reach the grid: moments\[0\] is in the same take.*"grid": "none"/)])
        // A word that is on the grid with the first one needs no silence of its own, and an accent with no grid moves nothing.
        expect(align(takes([4, 0.5, { go: 0.3, stop: 1.3 }]), { tempo: 120, moments: [{ scene: 'one', word: 'go' }, { scene: 'one', word: 'stop' }] }).problems).toEqual([])
        expect(align(base, { tempo: 120, moments: [{ scene: 'one', word: 'go' }, { scene: 'one', word: 'stop', grid: 'none' }] }).problems).toEqual([])
        const far = align(base, { tempo: 50, maxWait: 1, moments: [{ scene: 'one', beat: 1, word: 'now', grid: 'bar' }] })
        expect(far.problems[0]).toMatch(/^moments\[0\]: one\/1 "now" needs \d\.\d\d s of silence before its take to reach the next bar, and "maxWait" allows 1 s: Raise "maxWait" to \d\.\d\d or more, change the tempo, or give "grid": "beat" or "none"/)
        // A section that asks for nothing starts on the nearest beat, and stops no film. Short scenes are no sections.
        const soft = align(base, { tempo: 50, maxWait: 0.05, sections: [{ scene: 'one' }, { scene: 'one', beat: 1, word: 'now' }] })
        expect([soft.problems, soft.sections[1][2]]).toEqual([[], 0])
        const scenes = { ...base, scenes: ['a', 'b', 'c'].map((id, at) => ({ id, beats: [{ duration: at === 1 ? 0.2 : 3, hold: 0, words: [] }] })) }
        expect(align(scenes, { tempo: 40, maxWait: 0.1 }).problems).toEqual([])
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
            [{ moments: [{ scene: 'hook', word: 'Will' }] }, 'score.json: moments[0].word: the beat hook/0 says "Will" 2 times. Add "last": true for the last time, or "last": false for the first'],
            [{ moments: [{ scene: 'hook', word: 'Will', last: 1 }] }, 'score.json: moments[0].last: 1 is not true or false'],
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
            [{ sections: [{ scene: 'hook', arc: 1 }] }, 'score.json: sections[0].arc: 1 is not true or false'],
            [{ sections: [{ scene: 'hook', stops: {} }] }, 'score.json: sections[0].stops: dict is not a list. Give a list of places, such as [{ "beat": 1, "word": "physics" }, { "mark": "lands" }]'],
            [{ sections: [{ scene: 'hook', hits: [{ word: 'never' }] }] }, 'score.json: sections[0].hits[0].word: the beat hook/0 does not say "never"'],
            [{ sections: [{ scene: 'hook', hits: [{ word: 'run', seconds: 2 }] }] }, 'score.json: sections[0].hits[0].seconds: unknown key'],
            [{ sections: [{ scene: 'hook', rests: [{ word: 'run', seconds: 40 }] }] }, 'score.json: sections[0].rests[0].seconds: 40 is not a time. Give seconds from 0.2 to 12'],
            [{ sections: [{ scene: 'hook', stops: [{ mark: 'the die' }] }] }, 'score.json: sections[0].stops[0].mark: "the die" is not a name'],
            [{ moments: [{ mark: 'lands', grid: 'bar' }] }, 'score.json: moments[0].grid: unknown key'],
            [{ tempo: 400 }, 'score.json: tempo: 400 is not a tempo. Give beats in one minute, from 40 to 200'],
            [{ meter: 5 }, 'score.json: meter: 5 beats in a bar cannot be composed. Give 4, or 3 for a waltz'],
            [{ key: 'H major' }, 'score.json: key: "H major" is not a key. Give a note and its mode'],
            [{ maxWait: 0 }, 'score.json: maxWait: 0 is not a time'],
            [{ keep: 'yes' }, 'score.json: keep: "yes" is not true or false. Give true'],
            [{ seed: -1 }, 'score.json: seed: -1 is not a seed'],
        ]
        for (const [plan, message] of invalid) {
            await planned(folder, plan)
            const checked = plain('verify', folder, '--step', 'build')
            expect(checked.status, message).not.toBe(0)
            expect(checked.said.join('\n')).toContain(message)
            expect(checked.stderr).not.toContain('Traceback')
        }
        await writeFile(join(folder, 'score.json'), '{ "meter": 4.0 }')
        expect(plain('verify', folder, '--step', 'build').said.join('\n')).toContain('score.json: meter: 4.0 beats in a bar cannot be composed')
        // A film with a plan names no WAV, and the settings of the pad do nothing in it.
        await planned(folder, { mood: 'calm', key: 'D MAJOR' })
        await writeFile(join(folder, 'film.json'), JSON.stringify({ output: 'Tiny-Film' }))
        expect(plain('verify', folder, '--step', 'build').status).toBe(0)
        await writeFile(join(folder, 'film.json'), JSON.stringify({ output: 'Tiny-Film', mix: { seed: 7 } }))
        expect(plain('verify', folder, '--step', 'build').said.join('\n')).toContain('film.json: mix.seed: shapes the pad, and the score of score.json takes its place. Remove "seed" here, and give it in score.json')
        // The starts of another tool cannot move with the takes.
        await twoTakes(folder, FILM)
        await writeFile(join(folder, 'timing.json'), JSON.stringify({ ...TIMING, scenes: TIMING.scenes.map((scene, at) => ({ ...scene, start: at * 4 + 1.5 })) }))
        for (const step of ['build', 'score', 'check']) expect(plain('verify', folder, '--step', step).said.join('\n')).toContain('timing.json: scenes[0].start: is a start of its own')
        // An author who corrects a plan can read the words, whatever the plan is.
        await twoTakes(folder, FILM)
        await planned(folder, { tempo: 96, moments: [{ scene: 'hook', word: 'run' }, { scene: 'hook', word: 'it', last: true }] })
        expect(tool('score', folder).said.join('\n')).toContain('cannot reach the grid')
        expect(plain('beats', folder).status).toBe(0)
        await rm(join(folder, 'score.json'))
        expect(plain('verify', folder, '--step', 'score').said.join('\n')).toContain('score.json: the file: is missing')
    }, 120_000)
})

const MOODS = ['calm', 'intimate', 'wonder', 'tense', 'drive', 'triumph', 'mystery', 'night', 'machine', 'chase', 'lab', 'heist', 'launch', 'heart']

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
        for (const mood of MOODS) {
            const { notes } = composed(base, { tempo: 120, sections: [{ scene: 'one', mood }] })
            // The notes that start in the short pause are no more than the notes of the same length of speech around it.
            const started = (from: number, to: number) => notes.flat().filter(([part, at]) => !['riser', 'reverse'].includes(part) && at >= from && at < to).length
            const inside = started(5, 5.9), around = Math.max(started(4, 4.9), started(6, 6.9), started(3, 3.9), started(7, 7.9))
            expect(inside, mood).toBeLessThanOrEqual(around + 3)
        }
    })

    it('plays notes of the chord or of the key only, with the bass and the fifth that a chord has', () => {
        // A bass that walks goes from chord to chord by half steps, so it is not in the list.
        const PITCHED = ['pad', 'drone', 'shimmer', 'strings', 'choir', 'horns', 'lead', 'solo', 'keys', 'pluck', 'mallet', 'pizz', 'seq', 'ping', 'bells', 'spiccato', 'bass', 'pulse', 'sub']
        for (const mood of MOODS) {
            for (const [key, chords, tempo] of [['D major', undefined, 120], ['A minor', undefined, 120], ['D major', 'D A/C# Bm7 Gmaj7', 120], ['A minor', 'Am E7 Bm7b5 Faug', 60]] as const) {
                const { notes, slots, scale } = composed(base, { tempo, key, sections: [{ scene: 'one', mood, energy: 0.9, ...(chords ? { chords } : {}) }] })
                let checked = 0
                for (const [part, at, , note] of notes[0]!) {
                    const beat = at * tempo / 60 + 0.06
                    const slot = slots[0]!.find(([from, beats]) => from <= beat && beat < from + beats)
                    if (!PITCHED.includes(part) || !slot) continue
                    checked++
                    // A bass leads nowhere but to its chord. A tune and a counterpoint can pass through the key.
                    const free = ['lead', 'solo', 'strings', 'keys', 'bells', 'mallet'].includes(part) || ['tense', 'mystery', 'chase'].includes(mood)
                    expect([...slot[2], ...(free ? scale : [])], `${mood} in ${key}: ${part} plays ${note} at ${at}`).toContain(note % 12)
                }
                expect(checked, mood).toBeGreaterThan(40)
            }
        }
    })

    it('never holds a half step at the top of a chord', () => {
        for (const mood of ['calm', 'intimate', 'wonder']) {
            for (const key of ['F major', 'D major', 'A minor']) {
                const { notes, slots } = composed(takes([8, 1, { one: 0 }], [8, 1, { one: 0 }], [8, 1, { one: 0 }]), { tempo: 100, key, sections: [{ scene: 'one', mood, energy: 0.6 }] })
                for (const part of ['pad', 'choir']) {
                    for (const [from, beats] of slots[0]!) {
                        const held = notes[0]!.filter(([name, at, seconds]) => name === part && at <= (from + beats / 2) * 0.6 && at + seconds > (from + beats / 2) * 0.6).map(([, , , note]) => note).sort((a, b) => a - b)
                        if (held.length > 1) expect(held.at(-1)! - held.at(-2)!, `${mood} in ${key}`).toBeGreaterThan(1)
                    }
                }
            }
        }
    })

    it('plays more with more energy, plays softer under the voice, and gives a film of scenes a rise', () => {
        const parts = (energy: number) => new Set(composed(base, { tempo: 120, sections: [{ scene: 'one', mood: 'drive', energy, into: 'none' }] }).notes[0]!.map(([part]) => part))
        expect([...parts(0.95)]).toEqual(expect.arrayContaining([...parts(0.2), 'spiccato', 'shaker', 'toms']))
        for (const part of ['spiccato', 'shaker', 'toms']) expect(parts(0.2).has(part)).toBe(false)
        const { notes, phrases } = composed(base, { tempo: 120, sections: [{ scene: 'one', mood: 'drive', energy: 0.6 }] })
        const plucks = notes[0]!.filter(([part]) => part === 'pluck')
        const mean = (list: typeof plucks) => list.reduce((sum, [, , , , level]) => sum + level, 0) / list.length
        const under = (at: number) => phrases.some(([a, b]) => at > a && at < b - 0.5), open = (at: number) => phrases.every(([a, b]) => at < a - 0.6 || at > b + 0.2)
        expect(mean(plucks.filter(([, at]) => open(at))) / mean(plucks.filter(([, at]) => under(at)))).toBeGreaterThan(1.15)
        const scene = (id: string) => ({ id, beats: [{ duration: 8, hold: 1, words: [{ text: 'one', start: 0, end: 7 }] }] })
        const { energies } = composed({ ...base, scenes: ['a', 'b', 'c', 'd', 'e'].map(scene) }, { tempo: 120, mood: 'wonder' })
        expect(energies[2]! - energies[0]!).toBeGreaterThan(0.1)
        expect(energies[4]! - energies[3]!).toBeGreaterThan(0.2)
    })

    it('obeys what a section names, and takes a take with no word times as speech', () => {
        const only = (given: object) => new Set(composed(base, { tempo: 100, sections: [{ scene: 'one', mood: 'triumph', energy: 0.95, into: 'none', ...given }] }).notes[0]!.map(([part]) => (part === 'openhat' ? 'hats' : part)))
        for (const part of ['taiko', 'toms', 'sub', 'bells']) expect(only({ without: [part] }).has(part), part).toBe(false)
        for (const mood of ['tense', 'calm', 'drive']) expect([...only({ mood, instruments: ['bells'] })], mood).toEqual(['bells'])
        expect([...only({ instruments: ['clap'] })].filter((part) => !['impact', 'crash'].includes(part))).toEqual(['clap'])
        // Nor does the sound of a moment play what the section leaves out, unless the moment names it.
        const bells = (accent?: string) => composed(base, { tempo: 100, sections: [{ scene: 'one', mood: 'calm', without: ['bells'] }], moments: [{ scene: 'one', beat: 1, word: 'two', ...(accent ? { accent } : {}) }] }).notes[0]!.filter(([part]) => part === 'bells').length
        expect([bells(), bells('bell')]).toEqual([0, 2])
        // A moment can come before the first section, and its accent plays there.
        const early = composed(base, { tempo: 120, sections: [{ scene: 'one', beat: 2, mood: 'drive' }], moments: [{ scene: 'one', beat: 1, word: 'two', accent: 'impact' }] })
        expect(early.notes[0]!.some(([part, at]) => part === 'impact' && at < early.sections[0]![0] / 2 - 3)).toBe(true)
        const silent = { ...base, scenes: base.scenes.map((scene) => ({ ...scene, beats: scene.beats.map((beat) => ({ ...beat, words: [] })) })) }
        const { notes, phrases } = composed(silent, { tempo: 120, sections: [{ scene: 'one', mood: 'triumph', energy: 0.9 }] })
        expect(phrases).toHaveLength(2)
        for (const [part, at] of notes[0]!) if (part === 'lead') for (const [a, b] of phrases) expect(at < a || at > b - 0.05).toBe(true)
    })

    it('gives each mood of a film its own band', () => {
        const band = (mood: string, energy: number) => composed(base, { tempo: 112, key: 'E minor', sections: [{ scene: 'one', mood, energy, into: 'none' }] }).notes[0]!
        const parts = (mood: string, energy: number) => new Set(band(mood, energy).map(([part]) => part))
        expect([...parts('machine', 0.6)]).toEqual(expect.arrayContaining(['pulse', 'seq', 'kick', 'hats', 'tick']))
        expect([...parts('heist', 0.5)]).toEqual(expect.arrayContaining(['upright', 'snap', 'brush', 'keys']))
        expect([...parts('lab', 0.5)]).toEqual(expect.arrayContaining(['mallet', 'pizz', 'softkick', 'bells']))
        expect([...parts('chase', 0.8)]).toEqual(expect.arrayContaining(['pulse', 'spiccato', 'taiko', 'toms', 'horns']))
        for (const mood of ['night', 'heart', 'mystery']) for (const part of ['kick', 'toms', 'clap', 'hats']) expect(parts(mood, 0.5).has(part), `${mood} ${part}`).toBe(false)
        // A blow is softer on a word than in a pause.
        const spoken = composed(base, { tempo: 112 }).phrases
        for (const [mood, part] of [['machine', 'tick'], ['drive', 'kick'], ['lab', 'mallet']] as const) {
            const mean = (on: boolean) => { const rows = band(mood, 0.6).filter(([name, at]) => name === part && spoken.some(([a, b]) => at > a - 0.1 && at < b + 0.1) === on).map(([, , , , level]) => level); return rows.reduce((a, b) => a + b, 0) / rows.length }
            expect(mean(false), part).toBeGreaterThan(1.2 * mean(true))
        }
        // One player sings in the long pause, and never under a word.
        const { phrases } = composed(base, { tempo: 112 })
        for (const mood of ['heart', 'mystery']) {
            const sung = band(mood, 0.45).filter(([part]) => part === 'solo')
            expect(sung.length, mood).toBeGreaterThan(2)
            for (const [, at, seconds] of sung) for (const [a, b] of phrases) expect(at + seconds < a + 0.05 || at > b - 0.05, `${mood} at ${at}`).toBe(true)
        }
        // The second eighth of a heist is late, and that of a machine is not.
        const second = (mood: string, part: string) => band(mood, 0.6).filter(([name]) => name === part).map(([, at]) => (at / (60 / 112)) % 1).filter((place) => place > 0.4 && place < 0.8)
        expect(Math.min(...second('heist', 'keys'))).toBeGreaterThan(0.6)
        expect(Math.min(...second('machine', 'pulse'))).toBeLessThan(0.55)
        // A quiet film has no drums to lead it into its next scene.
        const scenes = takes([6, 2, { one: 0, two: 5 }], [6, 2, { one: 0, two: 5 }])
        const grows = (mood: string, more: number) => composed(scenes, { tempo: 80, sections: [{ scene: 'one', mood, energy: 0.2 }, { scene: 'one', beat: 1, mood, energy: 0.2 + more }] })
        expect(grows('night', 0.4).notes.flat().some(([part]) => part === 'taiko' || part === 'toms')).toBe(false)
        expect(grows('night', 0.4).sections[1]![3]).toContain('riser')
        expect(grows('chase', 0.5).sections[1]![3]).toContain('fill')
    }, 120_000)

    /** The shape of each section of a plan: its levels, and where it breathes, rests, stops and hits, in seconds. */
    const shaped = (base: unknown, plan: unknown, marks: unknown = null) => python(`
import tempo, compose, film, forms
base, given, marks = (json.loads(text) for text in sys.argv[1:4])
score, plan = tempo.align(base, given), tempo.filled(given, base["scenes"])
line = film.place(score.timing)
try:
    sections, notes, speech = compose.compose(plan, score, line, 5, marks)
except compose.Misplaced as error:
    print(json.dumps(str(error)))
    sys.exit()
beat = 60 / plan["tempo"]
print(json.dumps([{"start": s.start * beat, "end": s.end * beat, "lead": list(s.lead_in), "levels": [forms.line(s.form.levels, s.start + u / 20 * (s.end - s.start)) for u in range(21)], "breaths": s.form.breaths,
    "fall": [s.form.level(b[1] / beat, b[1]) - forms.line(s.form.levels, b[1] / beat) for b in s.form.breaths], "rests": [[a * beat, b * beat] for a, b, _ in s.form.rests], "stops": s.form.stops, "hushes": s.form.hushes, "hits": s.form.hits,
    "notes": [[n.part, n.at, n.seconds, n.note] for n in own]} for s, own in zip(sections, notes)]))`, JSON.stringify(base), JSON.stringify(plan), JSON.stringify(marks)) as { start: number; end: number; lead: string[]; levels: number[]; breaths: [number, number, number, number, number][]; fall: number[]; rests: [number, number][]; stops: [number, number][]; hushes: [number, number, number, number][]; hits: number[]; notes: [string, number, number, number][] }[]

    it('gives a section a quiet start, a build and a peak, and lets it breathe at the ends of sentences, also in a plan of three lines', () => {
        // A voice with no gap between its words: where a sentence ends, only its text says.
        const sentences = [7, 11, 5, 13, 9, 15], count = 60
        const text = sentences.map((words) => Array.from({ length: words }, () => 'word').join(' ') + '.').join(' ')
        const take = { duration: 0.4 * count, hold: 0.4, text, words: Array.from({ length: count }, (_, at) => ({ text: 'word', start: 0.4 * at, end: 0.4 * at + 0.4 })) }
        const talk = { intro: 0, lead: 1, gap: 0.4, tail: 4, scenes: [{ id: 'one', beats: [take, take, take] }, { id: 'two', beats: [take] }] }
        const ends = [0, 1, 2].flatMap((at) => sentences.map((_, k) => 1 + 24.4 * at + 0.4 * sentences.slice(0, k + 1).reduce((a, b) => a + b, 0)))
        const [only] = shaped(talk, { tempo: 100, key: 'D major', mood: 'calm' })
        const peak = Math.max(...only!.levels)
        expect(only!.levels[0]).toBeLessThan(peak - 4)
        expect(only!.levels[10]).toBeGreaterThan(only!.levels[0]!)
        expect(only!.levels.indexOf(peak)).toBeGreaterThan(8)
        expect(only!.breaths.length).toBeGreaterThan(3)
        for (const [, down, up, back, depth] of only!.breaths) {
            expect(Math.min(...ends.map((end) => (down >= end ? down - end : 99))), `${down}`).toBeLessThan(0.4)
            expect(depth).toBeLessThanOrEqual(6)
            expect(back - up).toBeGreaterThan(0.6)
        }
        for (const [at, [, , , , depth]] of only!.breaths.entries()) expect(only!.fall[at]).toBeCloseTo(-depth, 5)
        // No two are alike, and they are on no grid.
        const gaps = only!.breaths.slice(1).map((breath, at) => breath[1] - only!.breaths[at]![1]), lengths = only!.breaths.map(([, down, up]) => up - down)
        expect(Math.max(...lengths) - Math.min(...lengths)).toBeGreaterThan(0.3)
        expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(2)
        // The silence and the blows are for the author.
        expect([only!.rests, only!.stops, only!.hits]).toEqual([[], [], []])
        // The section that keeps one level has no shape. Nothing steps back where the voice is silent for long: the music speaks there.
        const [flat] = shaped(talk, { tempo: 100, sections: [{ scene: 'one', mood: 'wonder', arc: false }] })
        expect([Math.max(...flat!.levels.map(Math.abs)), flat!.breaths.length]).toEqual([0, 0])
        const [open] = shaped(base, { tempo: 100, sections: [{ scene: 'one', mood: 'wonder', energy: 0.4 }] })
        for (const [, down, up] of open!.breaths) expect(Math.min(up, 15.9) - Math.max(down, 10.4)).toBeLessThan(0.6)
    })

    it('rests, stops and hits where a section says: on words, and on marks of the picture', () => {
        const section = { scene: 'one', mood: 'drive', energy: 0.7, arc: false, into: 'none' }
        const marks = [{ name: 'lands', scene: 'one', time: 21.37 }, { name: 'lands', scene: 'two', time: 22 }, { name: 'other', scene: 'one', time: 3 }]
        // "four" of the second take is at 8.9 seconds: a lead of 1, the first take of 4, its hold of 0.9, and 3.
        const [own] = shaped(base, { tempo: 120, sections: [{ ...section, stops: [{ beat: 1, word: 'four' }], rests: [{ beat: 0, word: 'two', seconds: 1 }], hits: [{ mark: 'lands', scene: 'one' }] }] }, marks)
        expect(own!.stops).toEqual([[expect.closeTo(8.3, 1), expect.closeTo(8.9, 5)]])
        expect(own!.rests).toEqual(expect.arrayContaining([[expect.closeTo(2, 5), expect.closeTo(3, 5)]]))
        expect([...own!.hits].sort((a, b) => a - b)).toEqual([expect.closeTo(8.9, 5), 21.37])
        const inside = (from: number, to: number) => own!.notes.filter(([, at]) => at > from + 0.03 && at < to - 0.06)
        expect(inside(8.3, 8.9)).toEqual([])
        expect(inside(2, 3)).toEqual([])
        // A rest that ends on no blow comes back over a second. A stop comes back with its blow.
        expect(own!.breaths).toEqual([[expect.closeTo(2, 5), expect.closeTo(2.3, 5), expect.closeTo(3, 5), expect.closeTo(4.1, 5), 12]])
        const [hard] = shaped(base, { tempo: 120, sections: [{ ...section, rests: [{ beat: 0, word: 'two', seconds: 1 }], hits: [{ beat: 0, word: 'three' }] }] })
        expect(hard!.breaths).toEqual([])
        expect(own!.notes.some(([part, at]) => part === 'impact' && Math.abs(at - 8.9) < 1e-6)).toBe(true)
        expect(own!.notes.some(([part, at]) => part === 'spiccato' && Math.abs(at - 21.37) < 1e-6)).toBe(true)
        // A moment can be on a mark: its accent is at the time of the picture.
        const [accent] = shaped(base, { tempo: 120, sections: [section], moments: [{ mark: 'other', accent: 'taiko' }] }, marks)
        expect(accent!.notes.some(([part, at]) => part === 'taiko' && Math.abs(at - 3) < 1e-6)).toBe(true)
    })

    it('leaves the blow before a stop, and stops a build that asks for a place outside of its section', () => {
        const section = { scene: 'one', mood: 'drive', energy: 0.7, arc: false, into: 'none' }
        // The beat is 1.2 seconds, and the three words are 0.4 and 0.3 seconds after each other.
        const quick = takes([6, 1, { go: 0, on: 3, two: 3.4, three: 3.7 }])
        const [own] = shaped(quick, { tempo: 50, sections: [{ ...section, stops: [{ word: 'on' }, { word: 'two' }], hits: [{ word: 'three' }] }] })
        expect(own!.hits.map((at) => Math.round(at * 100) / 100).sort()).toEqual([4, 4.4, 4.7])
        const [first, second] = own!.stops
        expect(first).toEqual([expect.closeTo(2.8, 1), expect.closeTo(4, 5)])
        expect(second![0]).toBeGreaterThan(4.2)
        expect(second![1]).toBeCloseTo(4.4, 5)
        // A stop at the start of a section has its silence in the section before it.
        const two = takes([4, 1, { go: 0 }], [4, 1, { now: 0 }])
        const [before, after] = shaped(two, { tempo: 120, sections: [section, { ...section, beat: 1, stops: [{ beat: 1, word: 'now' }] }] })
        expect(before!.notes.filter(([, at]) => at > after!.start - 0.5 && at < after!.start - 0.1)).toEqual([])
        expect(before!.rests).toEqual([[expect.closeTo(after!.start - 0.6, 1), expect.closeTo(after!.start, 1)]])
        const marks = [{ name: 'lands', scene: 'one', time: 2 }]
        const plan = (more: object) => ({ tempo: 120, sections: [section, { ...section, beat: 1, ...more }] })
        expect(shaped(two, plan({ hits: [{ beat: 0, word: 'go' }] }))).toMatch(/^sections\[1\]\.hits\[0\]: the word "go" is at 1\.00 s, and the section is from \d\.\d\d to \d+\.\d\d s\. Name it in the section where it is$/)
        expect(shaped(two, plan({ stops: [{ mark: 'lands' }] }), marks)).toMatch(/^sections\[1\]\.stops\[0\]: the mark "lands" is at 2\.00 s, and the section is from/)
        expect(shaped(two, plan({ rests: [{ mark: 'lands', scene: 'two' }] }), marks)).toMatch(/^sections\[1\]\.rests\[0\]: the mark "lands" is not in the scene "two", and the section/)
    })

    it('makes room before a blow, from the end of the last sentence, and leaves the blow before it', () => {
        // The words of the first take end at 6.2, and those of the second start at 10.
        const talk = takes([7, 0.5, { one: 0, two: 3, three: 5 }], [6, 2, { now: 0.5, go: 4 }])
        const plan = (more: object, first: object = {}) => ({ tempo: 120, sections: [{ scene: 'one', mood: 'drive', energy: 0.3, ...first }, { scene: 'one', beat: 1, mood: 'triumph', energy: 0.9, ...more }] })
        const [, strong] = shaped(talk, plan({}))
        expect(strong!.lead).toContain('impact')
        const [[from, down, until, depth]] = strong!.hushes as [[number, number, number, number]]
        expect(until).toBeCloseTo(strong!.start, 5)
        expect(until - from).toBeGreaterThan(2)
        expect(until - from).toBeLessThan(3.7)
        expect(from).toBeCloseTo(6.3, 1)
        expect(down - from).toBeCloseTo(0.6, 5)
        expect(depth).toBeGreaterThanOrEqual(8)
        // A section that comes in with no blow, or after one that keeps its level, has none.
        expect(shaped(talk, plan({ into: 'bell' }))[1]!.hushes).toEqual([])
        expect(shaped(talk, plan({}, { arc: false }))[1]!.hushes).toEqual([])
        // A blow that is near the one before it has what is between them, and not more.
        const [, hit] = shaped(talk, plan({ hits: [] }, { hits: [{ beat: 0, word: 'three' }] }))
        expect(hit!.hushes[0]![0]).toBeGreaterThan(6.85)
        // A bell is no blow: the room is there too.
        const [, bell] = shaped(talk, { ...plan({}), moments: [{ scene: 'one', beat: 0, word: 'three', grid: 'none', accent: 'bell' }] })
        expect(bell!.hushes).toEqual(strong!.hushes)
        // A moment that names an impact has it too.
        const [, accent] = shaped(talk, { tempo: 120, sections: [{ scene: 'one', mood: 'drive', energy: 0.6 }, { scene: 'one', beat: 1, mood: 'drive', energy: 0.6 }], moments: [{ scene: 'one', beat: 1, word: 'go', grid: 'none', accent: 'impact' }] })
        expect(accent!.hushes).toEqual([[expect.any(Number), expect.any(Number), expect.closeTo(12.5, 0), expect.any(Number)]])
        // The name of a scene is no part of the music: the plan asks for a blow, or there is none.
        const named = { ...talk, scenes: [talk.scenes[0]!, { id: 'turn', beats: talk.scenes[0]!.beats }] }
        expect(shaped(named, { tempo: 80, sections: [{ scene: 'one', mood: 'heart', energy: 0.2 }, { scene: 'turn', mood: 'heart', energy: 0.6 }] })[1]!.hushes).toEqual([])
    })

    it('has no blows of its own in a heart or a night', () => {
        const scenes = takes([6, 2, { one: 0, two: 5 }], [6, 2, { one: 0, two: 5 }])
        for (const mood of ['heart', 'night']) {
            const [, louder] = shaped(scenes, { tempo: 80, sections: [{ scene: 'one', mood, energy: 0.2 }, { scene: 'one', beat: 1, mood, energy: 0.7 }] })
            expect(louder!.lead).not.toContain('impact')
            expect(louder!.notes.some(([part]) => part === 'impact'), mood).toBe(false)
            const [, named] = shaped(scenes, { tempo: 80, sections: [{ scene: 'one', mood, energy: 0.2 }, { scene: 'one', beat: 1, mood, energy: 0.7, into: 'impact' }] })
            expect(named!.lead).toEqual(['impact'])
        }
    })

    it('does not go around in a circle in a scene of minutes', () => {
        const long = takes(...Array.from({ length: 24 }, () => [8, 0.6, { one: 0, two: 4, three: 7.5 }] as [number, number, Record<string, number>]))
        for (const mood of ['wonder', 'drive', 'triumph']) {
            const { notes, sections } = composed(long, { tempo: 100, sections: [{ scene: 'one', mood }] })
            const blocks: Set<string>[] = []
            for (let from = sections[0]![0]; from + 16 <= sections[0]![1]; from += 16) blocks.push(new Set(notes[0]!.filter(([, at]) => at / 0.6 >= from - 0.1 && at / 0.6 < from + 15.9).map(([part, at, , note]) => `${part} ${note} ${Math.round((at / 0.6 - from) * 4)}`)))
            const alike = (a: Set<string>, b: Set<string>) => [...a].filter((note) => b.has(note)).length / new Set([...a, ...b]).size
            const nearest = blocks.slice(1).map((block, at) => Math.max(...blocks.slice(0, at + 1).map((before) => alike(block, before))))
            expect(nearest.length).toBeGreaterThan(15)
            expect(nearest.reduce((a, b) => a + b, 0) / nearest.length, mood).toBeLessThan(0.75)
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
        expect(a.notes[0]!.filter(([part, at, seconds]) => part === 'drone' && at + seconds > blow - 0.45)).toEqual([])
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
        for (const beat of [0, 0.5, 1]) {
            expect(power(bar + beat)).toBeGreaterThan(5 * power(bar + beat + 0.36))
            // To the hundredth of a second: the first sample that is a third of the hit.
            const window = samples.slice(Math.round((bar + beat - 0.1) * 48000) * 2, Math.round((bar + beat + 0.15) * 48000) * 2).map(Math.abs)
            const loudest = window.reduce((a, b) => Math.max(a, b), 0)
            expect(Math.abs(window.findIndex((value) => value > loudest / 3) / 2 / 48000 - 0.1)).toBeLessThan(0.01)
        }
    }, 240_000)

    it('plays in tune, balances the parts by what they sound like, and has its floor in the middle', () => {
        const desk = audio(`
import sys, json
from types import SimpleNamespace as of
import numpy as np
import compose, desk, instruments
from harmony import hz
def pitch(x, rate):
    x = x.mean(axis=1); x = x[: rate // 2 * 2]; f = np.fft.rfftfreq(1 << 18, 1 / rate); power = np.abs(np.fft.rfft(x * np.hanning(len(x)), 1 << 18))
    near = (f > want / 1.12) & (f < want * 1.12); return float(f[near][power[near].argmax()] / want)
out = {"pitch": {}}
for note in (50, 69):
    want = hz(note)
    for name, play in ((name, play) for name, play in desk.STAYS.items() if name != "air"):
        out["pitch"][f"{name} {note}"] = pitch(play(note, 2.0, "k"), instruments.SLOW)
    out["pitch"][f"solo {note}"] = pitch(instruments.solo([(0.0, 2.0, note, 0.4)], "k"), instruments.SLOW)
    kit = instruments.Kit(3)
    for name, what in (("keys", (0.5,)), ("pluck", (0.5, 0.6)), ("bell", (0.5,)), ("spiccato", (0.5,)), ("bass", (8, 0.5)), ("pulse", (40, 0.5)), ("upright", (12, 0.5)), ("seq", (0.5,)), ("mallet", (0.5,)), ("pizz", (0.5,)), ("ping", ())):
        out["pitch"][f"{name} {note}"] = pitch(kit.take(name, note, *what), instruments.RATE)
section = of(index=0, mood="calm")
player = desk.Player(kit, 3)
def level(part, count):
    notes = [compose.Note(part, 0.5, 3.0, 57 + 4 * k, 1.0) for k in range(count)]
    x = desk.part_track(part, notes, section, 0.0, 4 * desk.RATE, player, None)
    return float(20 * np.log10(desk.sounding(x, desk.RATE, False)) - desk.CHANNELS[part].level - desk.BALANCE["calm"].get(part, 0))
out["levels"] = [level("pad", 1), level("pad", 4), level("keys", 1), level("keys", 4)]
t = np.arange(desk.RATE) / desk.RATE
for f in (60, 1000):
    tone = np.sin(2 * np.pi * f * t).astype(np.float32)
    x = desk.centered(np.stack([tone, -tone], axis=1))[4800:-4800]
    out[f"side {f}"] = float(np.abs(x[:, 0] - x[:, 1]).max() / 2)
speech = of(total=40.0, windows=[(5.0, 7.2), (12.0, 18.0)])
dull = desk.band(np.random.RandomState(1).normal(size=(4 * desk.RATE, 2)), 100, 1200).astype(np.float32)
out["correction"] = [float(g) for g in desk.correction(dull, 0.5)]
strong, weak = of(start=0, end=80, energy=(0.9, 0.9), blow=0.0), of(start=0, end=80, energy=(0.4, 0.4), blow=0.0)
for name, section in (("strong", strong), ("weak", weak)):
    rise = desk.lift([section], speech, 0.5, 40.0)
    out[name] = [float(rise[500:720].max()), float(rise[1200:1800].max()), float(rise[1830:].max())]
print(json.dumps(out))`) as { pitch: Record<string, number>; levels: number[]; correction: number[]; strong: number[]; weak: number[] } & Record<string, number>
        for (const [name, ratio] of Object.entries(desk.pitch)) expect(Math.abs(ratio - 1), name).toBeLessThan(0.012)
        // One note or a chord of four, a pad or a piano: each part has its level beside the others.
        for (const level of desk.levels) expect(Math.abs(level + 20)).toBeLessThan(1)
        // A dull section gets more top, by some decibels and no more.
        expect(desk.correction.at(-3)).toBeGreaterThan(1.5)
        expect(Math.max(...desk.correction.map(Math.abs))).toBeLessThanOrEqual(4)
        expect(desk['side 60']).toBeLessThan(0.1)
        expect(desk['side 1000']).toBeGreaterThan(0.95)
        // A strong section comes up in a long pause only, and is back after it.
        expect(desk.strong[0]).toBe(0)
        expect(desk.strong[1]).toBeGreaterThan(1.5)
        expect(desk.strong[2]).toBe(0)
        expect(desk.weak).toEqual([0, 0, 0])
    }, 120_000)

    it('keeps its level between two sentences, in the WAV of a film that names none, and gets a level that leaves the voice clear', async () => {
        const folder = await film({ tempo: 100, mood: 'calm' })
        await writeFile(join(folder, 'film.json'), JSON.stringify({ output: 'Tiny-Film', mix: { effects: [], music: { carve: 4 } } }))
        // The hook says its words two times, with a pause of 0.9 seconds between them.
        const beat = timing.scenes[0]!.beats[0]!
        const double = { ...timing, scenes: [{ ...timing.scenes[0]!, beats: [{ ...beat, hold: 0.9 }, { ...beat, hold: 6 }] }, timing.scenes[1]!] }
        await writeFile(join(folder, 'script.json'), JSON.stringify({ ...script, scenes: [{ ...script.scenes[0]!, beats: [{ say: beat.say, hold: 0.9 }, { say: beat.say, hold: 6 }] }, script.scenes[1]!] }))
        await writeFile(join(folder, 'timing.json'), JSON.stringify(double))
        const result = tool('score', folder)
        expect(result.status, result.stderr).toBe(0)
        const wav = join(folder, 'audio', 'score.wav')
        // The first words end at 2.4, and the second start at 3.5.
        const pause = decibels(loudness(wav, 2.45, 3.4)), around = (decibels(loudness(wav, 1.5, 2.4)) + decibels(loudness(wav, 3.5, 4.4))) / 2
        // A quiet mood is some notes of a piano, and each of them dies away.
        expect(Math.abs(pause - around)).toBeLessThan(5)
        // Nothing that nobody asked for jumps by 9 dB in a quarter of a second while the voice speaks, or anywhere else.
        const samples = audioSamples(wav), rows: number[] = []
        for (let at = 0; at + 19200 < samples.length / 2; at += 2400) { let sum = 1e-9; for (let k = 2 * at; k < 2 * (at + 19200); k++) sum += samples[k]! ** 2; rows.push(10 * Math.log10(sum / 19200)) }
        const heard = rows.slice(20, -100)
        expect(heard.length).toBeGreaterThan(100)
        expect(Math.max(...heard.slice(5).map((level, at) => level - heard[at]!))).toBeLessThan(9)
        const mixed = tool('mix', folder)
        expect(mixed.status, mixed.stderr).toBe(0)
        expect(mixed.stdout).toMatch(/music level -\d+\.\d, which leaves the voice clear/)
        // It leaves 18.5 dB on average in the band of the voice, or 10.5 dB in the nearest beat.
        const [average, nearest] = audio(`
import json, sys, numpy as np, soundfile as sf, film, mix, studio
bed, voice = [sf.read(sys.argv[1] + f"/stills/{name}-only.wav", dtype="float32")[0] for name in ("bed", "voice")]
speaking = studio.spoken(voice, 48000)
spoke = np.interp(np.arange(len(voice)) * 100 / 48000, np.arange(len(speaking)) + 0.5, speaking.astype(float)) > 0.5
line = film.place(json.load(open(sys.argv[1] + "/timing.json")))
print(json.dumps([float(studio.band_level(voice, spoke, 48000) - studio.band_level(bed, spoke, 48000)), float(mix.nearness(voice, bed, spoke, line)[0][0])]))`, [folder]) as number[]
        expect(Math.min(average! - 18.5, nearest! - 10.5)).toBeCloseTo(0, 0)
        // The level that the mix found is in its record, so the step that mixes nothing gives the same advice.
        const advice = (said: string[]) => /(Raise|Lower) mix\.music\.level by ([\d.]+), to (-[\d.]+)/.exec(said.at(-1)!)
        const mixed2 = advice(mixed.said), again = advice(tool('loudness', folder).said)
        expect(mixed2).not.toBeNull()
        expect(again?.slice(1)).toEqual(mixed2!.slice(1))
        expect(Number(mixed2![3])).toBeCloseTo(Number(/music level (-[\d.]+)/.exec(mixed.stdout)![1]) + (mixed2![1] === 'Raise' ? 1 : -1) * Number(mixed2![2]), 0)
    }, 240_000)

    it('is silent in a stop, with a tail of reverb only, and lets a solo play one note at a time', async () => {
        const folder = await film({ tempo: 120, sections: [{ scene: 'hook', mood: 'triumph', energy: 0.9, arc: false, stops: [{ word: 'plan', scene: 'close', seconds: 1 }] }] })
        expect(tool('score', folder).status).toBe(0)
        const after = await timingOf(folder), wav = join(folder, 'audio', 'score.wav')
        const word = wordAt(after, 1, 2)
        // The second before the word is silent, also in the bass, and the blow is on the word.
        const samples = audioSamples(existsSync(wav) ? wav : join(folder, 'assets', 'score.wav'))
        const high = (from: number, to: number) => { let sum = 0, last = 0; for (let i = Math.round(from * 48000); i < Math.round(to * 48000); i++) { const value = samples[2 * i]!; sum += (value - last) ** 2; last = value } return 10 * Math.log10(sum / (to - from) + 1e-12) }
        const all = (from: number, to: number) => { let sum = 0; for (let i = 2 * Math.round(from * 48000); i < 2 * Math.round(to * 48000); i++) sum += samples[i]! ** 2; return 10 * Math.log10(sum / (to - from) + 1e-12) }
        expect(high(word - 1.6, word - 1.05) - high(word - 0.7, word - 0.05)).toBeGreaterThan(20)
        expect(all(word - 1.6, word - 1.05) - all(word - 0.7, word - 0.05)).toBeGreaterThan(20)
        expect(high(word, word + 0.3) - high(word - 0.7, word - 0.05)).toBeGreaterThan(20)
        // It is silent soon: what rings is shut too.
        expect(all(word - 1.6, word - 1.05) - all(word - 0.85, word - 0.75)).toBeGreaterThan(26)
        const solo = audio(`
import json, numpy as np
from types import SimpleNamespace as of
import compose, desk, instruments
from harmony import hz
player = desk.Player(instruments.Kit(3), 3)
notes = [compose.Note("solo", 0.5, 1.4, 69), compose.Note("solo", 1.3, 1.2, 74)]
x, rate = desk.stem("solo", notes, of(index=0, mood="heart"), 0.0, 4 * desk.RATE, player)
part = x[int(1.6 * rate) : int(2.3 * rate)].mean(axis=1)
power = np.abs(np.fft.rfft(part * np.hanning(len(part)), 1 << 16)) ** 2; f = np.fft.rfftfreq(1 << 16, 1 / rate)
at = lambda note: power[(f > hz(note) / 1.03) & (f < hz(note) * 1.03)].max()
print(json.dumps(float(10 * np.log10(at(74) / at(69)))))`) as unknown as number
        expect(solo).toBeGreaterThan(30)
    }, 240_000)

    it('lands a blow in room: it is far over the two seconds before it, also after a section that is loud', async () => {
        const folder = await film({ tempo: 120, sections: [{ scene: 'hook', mood: 'tense', energy: 0.62 }, { scene: 'close', mood: 'triumph', energy: 0.95 }] })
        const result = tool('score', folder)
        expect(result.status, result.stderr).toBe(0)
        const [, minutes, seconds] = /^ +(\d+):([\d.]+) +close.*into: .*impact/m.exec(result.stdout)!
        const blow = 60 * Number(minutes) + Number(seconds), samples = audioSamples(join(folder, existsSync(join(folder, 'assets', 'score.wav')) ? 'assets' : 'audio', 'score.wav'))
        const level = (at: number) => { let sum = 1e-9; for (let k = 2 * Math.round((at - 0.2) * 48000); k < 2 * Math.round((at + 0.2) * 48000); k++) sum += samples[k]! ** 2; return 10 * Math.log10(sum / 19200) }
        const row = (from: number, to: number) => Array.from({ length: Math.round((to - from) / 0.05) + 1 }, (_, at) => level(blow + from + 0.05 * at)).sort((a, b) => a - b)
        const before = row(-2.3, -0.6), after = row(0.05, 0.7)
        expect(after.at(-1)! - before[before.length >> 1]!).toBeGreaterThan(10)
    }, 240_000)

    it('composes to the marks of the picture, and again when one of them moves', async () => {
        const folder = await film({ tempo: 120, sections: [{ scene: 'hook', mood: 'drive', energy: 0.6, hits: [{ mark: 'lands' }] }] })
        expect(state(folder)).toMatchObject({ scoreMarks: true })
        const beat = tool('score', folder, '--beat')
        expect(beat.status, beat.stderr).toBe(0)
        expect(beat.said.join('\n')).toContain('Next: vizmatic narrated marks')
        const early = tool('score', folder)
        expect(early.said.join('\n')).toContain('audio/marks.json is missing, and score.json names a mark of the picture')
        const timing = await timingOf(folder)
        const length = timing.lead + timing.scenes.reduce((sum, scene) => sum + scene.beats.reduce((own, take) => own + take.duration + take.hold, 0) + timing.gap, 0) + timing.tail
        const marks = (name: string, time: number) => writeFile(join(folder, 'audio', 'marks.json'), JSON.stringify({ duration: length, marks: [{ name, scene: 'hook', time }] }))
        await marks('other', 3)
        expect(tool('score', folder).said.join('\n')).toContain('score.json: no scene marks "lands". The marks of the film are: other')
        await marks('lands', 3)
        expect(tool('score', folder).status).toBe(0)
        expect(state(folder).score).toMatchObject({ current: true })
        await marks('lands', 3.4)
        expect(state(folder).score).toMatchObject({ current: false })
        // The mark is in the scene "hook", so a section of another scene cannot have it.
        await planned(folder, { tempo: 120, sections: [{ scene: 'hook', mood: 'drive', energy: 0.6 }, { scene: 'close', mood: 'drive', energy: 0.6, hits: [{ mark: 'lands' }] }] })
        const outside = tool('score', folder)
        expect(outside.status).not.toBe(0)
        expect(outside.said.join('\n')).toMatch(/score\.json: sections\[1\]\.hits\[0\]: the mark "lands" is at 3\.40 s, and the section is from/)
    }, 240_000)

    it('keeps the score that a film has, for a plan that says so, until the plan does not', async () => {
        const folder = await film({ tempo: 110, mood: 'calm', keep: true }), wav = join(folder, 'assets', 'score.wav')
        // There is no score yet, so the first one is composed.
        expect(tool('score', folder).said.join('\n')).toContain('assets/score.wav is written')
        const composed = await readFile(wav)
        expect(state(folder).score).toEqual({ current: true, why: 'assets/score.wav is kept, because score.json has "keep": true', moves: false })
        // To keep it is not another music: without the word, the same WAV is still the score of this plan.
        await planned(folder, { tempo: 110, mood: 'calm' })
        expect(state(folder).score).toMatchObject({ current: true, why: 'assets/score.wav is the score of this timing and of this score.json' })
        // Tools that changed write another name into the mark. A plan that keeps its score has it as it is, and one that does not has it composed again.
        const other = audio(`
import json, sys, soundfile as sf, film, numpy as np
from pathlib import Path
path = Path(sys.argv[1]); mark = film.score_mark(path); x, rate = sf.read(path, dtype="int32")
film.write_score(path, (x[:, :] >> 8).astype("<i4").view(np.uint8).reshape(-1, 4)[:, :3].tobytes(), rate, "0" * 16 + mark[16:])
print(json.dumps(film.score_mark(path)))`, [wav]) as unknown as string
        expect(other).toMatch(/^0{16}\.[0-9a-f]{8}$/)
        expect(state(folder).score).toMatchObject({ current: false })
        await planned(folder, { tempo: 110, mood: 'calm', keep: true })
        expect(state(folder).score).toEqual({ current: true, why: 'assets/score.wav is kept, because score.json has "keep": true', moves: false })
        expect(tool('score', folder).said.join('\n')).toContain('assets/score.wav is kept')
        expect(tool('mix', folder).status).toBe(0)
        // What the plan asks for is another music now. The film keeps the one that it has, and says so.
        await planned(folder, { tempo: 110, mood: 'wonder', keep: true })
        expect(state(folder).score.why).toContain('The timing or score.json changed after it, so it can be beside the words. To compose it again, take "keep" out of score.json')
        expect(tool('score', folder).said.join('\n')).toContain('changed after it')
        expect(tool('mix', folder).stdout).toContain('assets/score.wav is kept')
        expect((await readFile(wav)).subarray(-9000).equals(composed.subarray(-9000))).toBe(true)
        await planned(folder, { tempo: 110, mood: 'wonder' })
        expect(tool('score', folder).said.join('\n')).toContain('assets/score.wav is written')
    }, 240_000)

    it('mixes and resounds no score of another timing, and leaves a WAV that is not its own', async () => {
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
        expect(state(folder).mix).toMatchObject({ current: false, why: 'the score is not current, and is composed first: the timing or score.json changed after the last score' })
        const movie = await tinyMovie(folder, 18.5)
        await record(folder, movie)
        expect(tool('resound', folder).said.join('\n')).toContain('the score is not current, and is composed first')
        expect(tool('score', folder).status).toBe(0)
        // The mark is in the WAV, so a clone that has the WAV and none of the takes knows it.
        const composed = await readFile(join(folder, 'assets', 'score.wav'))
        expect(composed.toString('latin1', 0, 200)).toContain('vizmatic narrated score ')
        expect(tool('score', folder).said.join('\n')).toContain('is the score of this timing and of this score.json')
        // An edit of it, or a WAV of somebody else, is the music that the author chose: the step keeps the beat, and the mix plays it.
        const edited = Buffer.from(composed)
        edited.fill(0, edited.length - 6000)
        for (const own of [edited, (ffmpeg('-f', 'lavfi', '-i', 'sine=frequency=440:duration=18:sample_rate=48000', join(folder, 'own.wav')), await readFile(join(folder, 'own.wav')))]) {
            await writeFile(join(folder, 'assets', 'score.wav'), own)
            await planned(folder, { tempo: own === edited ? 117 : 126, mood: 'wonder' })
            const left = tool('score', folder)
            expect(left.status, left.stderr).toBe(0)
            expect(left.said.join('\n')).toContain('assets/score.wav is a file of your own, so it is left as it is')
            expect((await readFile(join(folder, 'assets', 'score.wav'))).equals(own)).toBe(true)
            expect(state(folder).score).toMatchObject({ current: true, moves: false })
            expect(tool('mix', folder).status).toBe(0)
        }
    }, 240_000)
})
