import { describe, expect, it } from 'vitest'
import { captionLines, circle, clockOf, compileFilm, dynamic, fadeIn, film, group, image, narrated, narration, point3d, rig3d, scene3d, surface, text, to, trail3d, vector3d, type ImageOp, type NarrationTiming, type PathOp } from '../src/stage/index'
import { captionsToSrt, chapterMetadata } from '../src/video'

const timing: NarrationTiming = {
    scenes: [
        {
            id: 'intro', title: 'The problem', beats: [
                { say: 'Latency climbs. Should we page?', duration: 3, hold: 1, words: [{ text: 'Latency', start: 0.2, end: 0.7 }, { text: 'climbs.', start: 0.7, end: 1.2 }, { text: 'Should', start: 1.8, end: 2.1 }, { text: 'we', start: 2.1, end: 2.2 }, { text: 'page?', start: 2.2, end: 2.8 }] },
                { say: 'Qwen 27B decides.', duration: 2, words: [{ text: 'Qwen', start: 0.1, end: 0.5 }, { text: 'twenty seven B', start: 0.5, end: 1.3 }, { text: 'decides.', start: 1.3, end: 1.9 }] },
            ],
        },
        { id: 'model', title: 'The model', beats: [{ say: 'One pass.', duration: 1.5, hold: 0.5, words: [{ text: 'One', start: 0.1, end: 0.4 }, { text: 'pass.', start: 0.4, end: 1 }] }] },
    ],
}

// Synthetic product names cover dotted tokens and version numbers.
const productCaptionSamples = [
    'Acme.io ships Nova.js 22.23.4 with OrbitDB 1.25.0. Values include 3.8, 0.17, and .5.',
    'Northstar.dev starts Comet.js. A second line keeps 4.6 intact!',
]

describe('the clock of the voice outside of a scene', () => {
    it('has the times of a scene, of a beat and of a word that the clock of the scene has', async () => {
        // A timing with a lead and a gap of its own, and a scene with a start of its own.
        const spaced: NarrationTiming = { ...timing, lead: 2, gap: 0.5, scenes: [timing.scenes[0]!, { ...timing.scenes[1]!, start: 12 }] }
        const { word, beat, scene } = clockOf(spaced)
        await compileFilm(film({ fps: 10 }, (s) => {
            for (const inside of narration(s, spaced).scenes) {
                const { id, start, end, next, opens, beats, title } = inside
                expect(scene(id)).toMatchObject({ id, start, end, next, opens, beats, title })
                expect(scene(id).words(0)).toEqual(inside.words(0))
            }
        }))
        expect([word('intro', 0, 'climbs'), word('intro', 1, 'twenty seven', { edge: 'end' }), word('model', 0, 'pass')]).toEqual([2.7, 2 + 4 + 1.3, 12.4])
        expect(beat('intro', 1)).toMatchObject({ start: 6, end: 8, until: 8 })
        expect(scene('intro').cue('should we page').start).toBeCloseTo(3.8, 9)
        expect(clockOf(spaced)).toBe(clockOf(spaced))
    })

    it('stops at a word that the voice does not say, and at one that it says two times', () => {
        const words = ['the', 'bell', 'and', 'the', 'bell'].map((text, i) => ({ text, start: i, end: i + 0.5 }))
        const { word, beat, scene } = clockOf({ lead: 1, scenes: [{ id: 'one', beats: [{ say: 'the bell and the bell', duration: 5, words }] }] })
        expect(() => word('one', 0, 'drum')).toThrow('narration: scene "one": the voice never says "drum" in beat 0')
        expect(() => word('one', 0, 'bell')).toThrow(/the voice says "bell" 2 times: in beat 0 at 2 s and in beat 0 at 5 s.*Or say which one: \{ nth: 0 \} is the first, and \{ nth: 1 \} is the last/)
        expect([word('one', 0, 'bell', { nth: 0 }), word('one', 0, 'bell', { nth: 1 }), word('one', 0, 'the bell', { nth: 1, edge: 'end' })]).toEqual([2, 5, 5.5])
        expect(() => word('one', 0, 'bell', { nth: 2 })).toThrow('the voice says "bell" 2 times in beat 0: 2 s, 5 s. Number 2 is not there')
        expect(() => word('one', 0, 'bell', { nth: -1 })).toThrow('Give { nth: 0 } for the first one')
        expect(() => word('one', 0, 'bell', 1 as never)).toThrow('clockOf: word: the last argument is 1. Give options, such as { nth: 1 }')
        expect(() => word('one', 0, 'bell', { n: 1 } as never)).toThrow('there is no option n')
        expect(() => word('one', 3, 'bell', { nth: 0 })).toThrow('narration: scene "one" has no beat 3')
        expect(() => beat('one', 1)).toThrow('narration: scene "one" has no beat 1')
        expect(() => scene('two')).toThrow('narration: no scene "two". The scenes are: one')
        expect(() => clockOf({} as NarrationTiming)).toThrow('clockOf: give the timing of the film')
    })

    it('uses a cue that the script declares, as the scene does', async () => {
        const declared: NarrationTiming = { scenes: [{ ...timing.scenes[0]!, beats: [{ ...timing.scenes[0]!.beats[0]!, cues: [{ id: 'page', phrase: 'should we page' }] }, timing.scenes[0]!.beats[1]!] }, timing.scenes[1]!] }
        const build = () => compileFilm(film({ fps: 10 }, (s) => { narration(s, declared).scene('intro') }))
        await expect(build()).rejects.toThrow('drives nothing in the film: scene "intro": page')
        clockOf(declared).scene('intro').cue('page')
        await expect(build()).resolves.toBeDefined()
    })

    it('has the lead and the gap of the film, or stops the film', async () => {
        const own: NarrationTiming = { ...timing, lead: 2, gap: 0.5 }, build = (options: { lead?: number; gap?: number }) => compileFilm(film({ fps: 10 }, (s) => { narration(s, own, options) }))
        const { word } = clockOf(own)
        // A clock that gave no time says nothing.
        await build({ lead: 3 })
        expect(() => word('intro', 0, 'climbs')).toThrow('clockOf: the clock has a lead of 2 and a gap of 0.5, and the narration of the film has a lead of 3 and a gap of 0.5, so its words come at other times. Give both the same: clockOf(timing, { lead: 3, gap: 0.5 })')
        await expect(build({ gap: 1 })).rejects.toThrow('clockOf(timing, { lead: 2, gap: 1 })')
        await expect(build({})).resolves.toBeDefined()
        expect(word('intro', 0, 'climbs')).toBeCloseTo(2.7, 9)
        const later: NarrationTiming = { ...timing }
        await compileFilm(film({ fps: 10 }, (s) => { narration(s, later, { lead: 3 }) }))
        expect(clockOf(later, { lead: 3 }).word('intro', 0, 'climbs')).toBeCloseTo(3.7, 9)
        expect(() => clockOf(later).word('intro', 0, 'climbs')).toThrow('a lead of 0.6')
    })

    it('is for the film that has its lead, when two films have one timing', async () => {
        const shared: NarrationTiming = { ...timing, lead: 2, gap: 0.5 }, heard: number[] = []
        /** A film with a clock for the top of its module, which it also asks on each frame. */
        const filmOf = (lead: number) => {
            const voice = clockOf(shared, { lead })
            const at = voice.word('intro', 0, 'climbs')
            return film({ fps: 10 }, (s) => { narration(s, shared, { lead }); s.add(dynamic(() => { heard.push(clockOf(shared, { lead }).word('intro', 0, 'climbs')); return circle(at) })) })
        }
        const [first, second] = [filmOf(2), filmOf(3)], compiled = [await compileFilm(first), await compileFilm(second)]
        heard.length = 0
        for (const one of [...compiled, compiled[0]!]) one.frame(1)
        expect(heard).toEqual([2.7, 3.7, 2.7].map((time) => expect.closeTo(time, 9)))
        // A third film with no clock of its own does not take the clock of another one for its own.
        await expect(compileFilm(film({ fps: 10 }, (s) => { narration(s, shared, { lead: 4 }) }))).resolves.toBeDefined()
        // A clock that is made after the narration of its film is for that film too.
        const afterwards: NarrationTiming = { ...timing, lead: 2, gap: 0.5 }, later = (lead: number) => compileFilm(film({ fps: 10 }, (s) => { narration(s, afterwards, { lead }) }))
        await later(3)
        const voice = clockOf(afterwards, { lead: 3 })
        expect(voice.word('intro', 0, 'climbs')).toBeCloseTo(3.7, 9)
        await expect(later(5)).resolves.toBeDefined()
        expect(voice.word('intro', 0, 'climbs')).toBeCloseTo(3.7, 9)
        // A film that asks a clock with another lead still stops.
        const wrong = await compileFilm(film({ fps: 10 }, (s) => { narration(s, shared, { lead: 5 }); s.add(dynamic(() => circle(clockOf(shared, { lead: 2 }).word('intro', 0, 'climbs')))) })).catch((error: Error) => error)
        expect(() => { if (wrong instanceof Error) throw wrong; wrong.frame(1) }).toThrow('the narration of the film has a lead of 5')
    })

    it('places the scenes one time for all calls', () => {
        const once: NarrationTiming = { lead: 1, gap: 0, scenes: timing.scenes.map((scene) => ({ ...scene })) }, voice = clockOf(once)
        // Nothing of the scenes is read again.
        once.scenes.forEach((scene) => Object.defineProperty(scene, 'beats', { get: () => { throw new Error('read again') } }))
        expect(clockOf(once)).toBe(voice)
        expect(() => clockOf(once, { lead: 9 })).toThrow('read again')
    })
})

describe('narration', () => {
    it('places beats after the lead, with holds inside a scene and a gap between scenes', async () => {
        let scenes: { id: string; start: number; end: number }[] = []
        let duration = 0
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const voice = narration(s, timing, { lead: 2, gap: 0.5 })
            scenes = voice.scenes.map((scene) => ({ id: scene.id, start: scene.start, end: scene.end }))
            duration = voice.duration
            expect(voice.scene('intro').beats[1]).toMatchObject({ start: 6, end: 8, until: 8 })
            expect(voice.placements().map((placed) => placed.start)).toEqual([2, 6, 8.5])
        }))
        expect(scenes).toEqual([{ id: 'intro', start: 2, end: 8 }, { id: 'model', start: 8.5, end: 10.5 }])
        expect(duration).toBe(10.5)
        // The film lasts until the voice ends, even with nothing on screen.
        expect(compiled.duration).toBeCloseTo(10.5, 6)
    })

    it('finds a spoken phrase, ignores case and punctuation, and reads a word that holds several tokens', async () => {
        await compileFilm(film({ fps: 10 }, (s) => {
            const scene = narration(s, timing, { lead: 2 }).scene('intro')
            expect(scene.cue('should we PAGE')).toEqual({ start: 3.8, end: 4.8 })
            expect(scene.cue('twenty seven')).toEqual({ start: 6.5, end: 7.3 })
            expect(scene.cue('decides', 1).start).toBeCloseTo(7.3, 6)
        }))
    })

    it('brings the words of a text as the voice says them, and stops the build for words that it does not say', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const scene = narration(s, timing, { lead: 2 }).scene('intro')
            expect(scene.words('should we page').map((word) => [word.text, Math.round(word.start * 100) / 100])).toEqual([['Should', 3.8], ['we', 4.1], ['page', 4.2]])
            expect(scene.words(1).map((word) => word.text)).toEqual(['Qwen', 'twenty seven B', 'decides'])
            const line = text('Should we\nPAGE?', { size: 80 })
            scene.showWords(line)
            const at = (time: number, read: (glyph: (typeof line.chars)[number]) => boolean) => { let out = ''; s.at(time, () => { out = line.chars.map((glyph) => (read(glyph) ? '#' : '.')).join('') }); return out }
            const seen = (time: number) => at(time, (glyph) => line.mounted && glyph.get('visible') && glyph.get('opacity') > 0.5)
            // "Should" at 3.8, "we" at 4.1 and "page" at 4.2, each with a lead of 0.1 and a fade of 0.22.
            expect(seen(3.95)).toBe('######.......')
            expect(seen(4.15)).toBe('########.....')
            expect(seen(4.6)).toBe('#############')
            // Each word rises to its place, and the first one is there while the last one moves.
            const home = line.chars.map((glyph) => { let y = 0; s.at(9, () => { y = glyph.get('y') }); return y })
            expect(at(4.15, (glyph) => Math.abs(glyph.get('y') - home[line.chars.indexOf(glyph)]!) < 0.5)).toBe('######.......')
            expect(() => scene.showWords(text('Should we sleep?'))).toThrow('the voice never says "Should we sleep?"')
            expect(() => scene.showWords(line)).toThrow('A node shows one time')
            expect(() => scene.showWords(circle(10) as never)).toThrow('showWords takes a text')
            expect(() => scene.showWords(text('decides'), null as never)).toThrow('the options are null')
            expect(() => scene.words(1, 0)).toThrow('the second argument has no job')
            // A hide on a word of the text would leave the words after it unseen.
            const late = text('Qwen twenty seven B decides.', { size: 40 })
            scene.showWords(late)
            expect(() => scene.hide('decides', late)).toThrow('A viewer would see it blink')
        }))
        // Nothing of the text shows before its first word.
        expect(compiled.frame(3.6).ops.length).toBe(0)
    })

    it('reads the words of a text by their place, in beats that touch, in timed words that hold several, and beside declared cues', async () => {
        const word = (said: string, start: number) => ({ text: said, start, end: start + 0.4 })
        const touching: NarrationTiming = { scenes: [
            { id: 'one', beats: [
                { say: 'One two', duration: 1, words: [word('One', 0), word('two', 0.6)] },
                { say: "Three, don't four - twenty seven B decides result", duration: 5, hold: 1, cues: [{ id: 'result', phrase: 'four' }], words: [word('Three,', 0), word("don't", 0.6), word('four', 1.2), word('twenty seven B', 2), word('decides', 3), word('result', 4)] },
            ] },
            { id: 'two', beats: [{ say: 'One end.', duration: 1, hold: 1, words: [word('One', 0.1), word('end.', 0.6)] }] },
        ] }
        await compileFilm(film({ fps: 10 }, (s) => {
            const voice = narration(s, touching, { lead: 1, gap: 1 }), scene = voice.scene('one')
            // The second beat starts when the first one ends, with its first word at 0.
            expect(scene.words("three don't").map((found) => [found.text, found.start])).toEqual([['Three', 2], ["don't", 2.6]])
            expect(scene.words('B decides').map((found) => found.text)).toEqual(['twenty seven B', 'decides'])
            expect(scene.words('result').map((found) => found.text)).toEqual(['four'])
            const starts = (line: ReturnType<typeof text>) => { scene.showWords(line, { rise: 0, lead: 0, fade: 0.1 }); return (glyph: number) => [2, 2.6, 3.2, 4, 5, 6].find((time) => { let on = false; s.at(time + 0.09, () => { on = line.mounted && line.chars[glyph]!.get('visible') && line.chars[glyph]!.get('opacity') > 0.5 }); return on }) }
            const dash = starts(text("Three, don't four - twenty"))
            // "Three," has 6 glyphs, "don't" 5, "four" 4, and the dash comes with "four".
            expect([dash(0), dash(6), dash(11), dash(15), dash(16)]).toEqual([2, 2.6, 3.2, 3.2, 4])
            const inside = starts(text('B decides'))
            expect([inside(0), inside(1)]).toEqual([4, 5])
            // The text is the phrase, and not the cue with the same letters.
            const same = starts(text('result'))
            expect(same(0)).toBe(6)
            expect(scene.usedCues.has('result')).toBe(true)
            const second = voice.scene('two')
            expect(() => second.showWords(text('One end.'), { lead: 30 })).toThrow('The most lead that fits is')
            expect(() => second.showWords(text('One end.'), { beat: 3 })).toThrow('has no beat 3')
        }))
    })

    it('gives each word of a text its options, and says what to do when the words cannot come', async () => {
        const word = (said: string, start: number) => ({ text: said, start, end: start + 0.3 })
        const twice: NarrationTiming = { scenes: [
            { id: 'one', beats: [
                { say: 'Nobody is coming.', duration: 2, words: [word('...', 0), word('Nobody', 0), word('is', 0.5), word('coming.', 1)] },
                { say: 'Nobody else. Nobody at all.', duration: 4, words: [word('Nobody', 0), word('else.', 0.5), word('Nobody', 1.5), word('at', 2), word('all.', 2.4)] },
                { say: 'A straße.', duration: 2, hold: 1, words: [word('A', 0), word('straße.', 0.5)] },
                { say: 'Silence.', duration: 1 },
            ] },
            { id: 'two', beats: [{ say: 'The last word.', duration: 1.3, words: [word('The', 0), word('last', 0.5), word('word.', 1)] }] },
        ] }
        await compileFilm(narrated({ fps: 10, width: 1920, height: 1080, timing: { lead: 1, gap: 0, ...twice }, scenes: {
            one: (s, scene) => {
                const opacity = (line: ReturnType<typeof text>, glyph: number, time: number) => { let value = 0; s.at(time, () => { value = line.mounted && line.chars[glyph]!.get('visible') ? line.chars[glyph]!.get('opacity') : 0 }); return value }
                const lift = (line: ReturnType<typeof text>, glyph: number, time: number) => { let y = 0; s.at(time, () => { y = line.chars[glyph]!.get('y') }); return y }
                const line = text('is coming', { size: 100 })
                scene.showWords(line, { rise: 60, fade: 0.5, lead: 0.4 })
                // "is" at 1.5 starts at 1.1 and is there at 1.6. It comes from 60 under its place, and moves up.
                expect(opacity(line, 0, 1.1)).toBe(0)
                expect(opacity(line, 0, 1.35)).toBeGreaterThan(0.2)
                expect(opacity(line, 0, 1.35)).toBeLessThan(0.8)
                expect(opacity(line, 0, 1.61)).toBe(1)
                expect(lift(line, 0, 1.1) - lift(line, 0, 1.7)).toBeCloseTo(60, 1)
                expect(opacity(line, 2, 1.55)).toBe(0)
                // Letters that are two letters in capitals, and a tab between two words.
                const sharp = text('A\tstraße', { size: 40, uppercase: true })
                scene.showWords(sharp)
                // The box of the tab comes with the word before it, and not before the first word.
                expect(sharp.chars.map((_, glyph) => opacity(sharp, glyph, 7.3) > 0)).toEqual(sharp.chars.map((_, glyph) => glyph < 2))
                expect(sharp.chars.filter((glyph) => opacity(sharp, sharp.chars.indexOf(glyph), 9) === 1 || String(glyph.data['key']).trim() === '').length).toBe(sharp.chars.length)
                expect(scene.words(0).map((found) => found.text)).toEqual(['Nobody', 'is', 'coming'])
                expect(scene.words('else', 1).map((found) => found.start)).toEqual([3.5])
                expect(() => scene.words('Nobody', 0)).not.toThrow()
                expect(scene.words('Nobody', 0)[0]!.start).toBe(1)
                expect(() => scene.words(3)).toThrow('the timing has no word times for the beat 3')
                expect(() => scene.showWords(text('Nobody'))).toThrow(/showWords: the voice says "Nobody" 3 times.*Name the beat, such as { beat: 0 }$/)
                expect(() => scene.showWords(text('Nobody'), { beat: 1 })).toThrow('Take the time of each word from c.words(1), and play the text with s.at')
                expect(() => scene.showWords(text('is coming. Nobody else'))).toThrow('in the beats 0 to 1, and a text comes with the words of one beat')
                expect(() => scene.showWords(text('else'), { duration: 2 } as never)).toThrow('showWords has no option "duration". Its options are: beat, lead, fade, rise')
                expect(() => scene.showWords(text('else'), { fade: 0 })).toThrow('the fade is more than 0')
                expect(() => scene.showWords(text('else'), { rise: Number.NaN })).toThrow('lead, fade and rise are numbers')
                // The glyphs of a text that a film changed by hand do not follow its letters.
                const broken = text('at all')
                broken.source = 'at noon'
                expect(() => scene.showWords(broken)).toThrow('scene "one": showWords: the glyphs of "at noon" do not follow its letters')
                const there = text('at all')
                s.add(there)
                expect(() => scene.showWords(there)).toThrow(/shows already at "at all": .*Remove that play, or hide the text before\.$/)
            },
            two: (s, scene) => {
                s.add(circle(20))
                // The scene before leaves until 0.05 seconds before this word, so the lead of 0.1 is cut there.
                const first = text('THE LAST', { size: 40, uppercase: true })
                scene.showWords(first)
                let seen = -1
                s.at(scene.window.from - 0.01, () => { seen = first.mounted && first.chars[0]!.get('visible') ? first.chars[0]!.get('opacity') : 0 })
                expect(scene.start - scene.window.from).toBeLessThan(0.1)
                expect(seen).toBe(0)
                // The fade of the first word ends in time, and the fade of the last word does not.
                expect(() => scene.showWords(text('The last word.'), { fade: 0.5, lead: 0 })).toThrow('what arrives would never be there in full')
            },
        } }))
    })

    it('reads the words of a text in capitals from its source, and names a play that shows the text before its words', async () => {
        const word = (said: string, start: number) => ({ text: said, start, end: start + 0.3 })
        // In capitals, one letter of the first word is a letter and two marks, which read as two words.
        const greek: NarrationTiming = { scenes: [{ id: 'one', beats: [{ say: 'Ταΐζω εδώ', duration: 2, hold: 1, words: [word('Ταΐζω', 0), word('εδώ', 0.8)] }] }] }
        const build = (after: boolean) => compileFilm(narrated({ fps: 10, timing: { lead: 1, gap: 0.4, tail: 1, ...greek }, scenes: { one: (s, scene) => {
            const line = text('Ταΐζω εδώ', { uppercase: true })
            scene.showWords(line)
            if (after) s.add(line)
        } } }))
        expect((await build(false)).frame(3).ops.length).toBeGreaterThan(0)
        await expect(build(true)).rejects.toThrow('Remove that play: showWords puts the text on the stage')
    })

    it('stops the build when the voice does not say the phrase', async () => {
        await expect(compileFilm(film({ fps: 10 }, (s) => {
            narration(s, timing).scene('intro').on('we roll back', () => {})
        }))).rejects.toThrow('scene "intro": the voice never says "we roll back"')
        await expect(compileFilm(film({ fps: 10 }, (s) => {
            narration(s, timing).scene('intro').cue('page', 1)
        }))).rejects.toThrow('never says "page" in beat 1')
        await expect(compileFilm(film({ fps: 10 }, (s) => {
            narration(s, timing).scene('outro')
        }))).rejects.toThrow('no scene "outro". The scenes are: intro, model')
    })

    it('stops the build when the voice says the phrase two times, and takes a longer phrase or the beat', async () => {
        // The voice says "we" two times in one beat, and "the" in two beats.
        const word = (text: string, start: number) => ({ text, start, end: start + 0.2 })
        const said: NarrationTiming = { scenes: [{ id: 'intro', beats: [
            { say: 'We page when we see the alert.', duration: 3, words: [word('We', 0.1), word('page', 0.4), word('when', 0.7), word('we', 1.0), word('see', 1.3), word('the', 1.6), word('alert.', 1.9)] },
            { say: 'The model decides.', duration: 2, words: [word('The', 0.1), word('model', 0.4), word('decides.', 0.9)] },
        ] }] }
        const built: number[] = []
        await compileFilm(film({ fps: 10 }, (s) => {
            const scene = narration(s, said, { lead: 1 }).scene('intro')
            // A longer phrase with more words after it starts at the same word, so the cue keeps its time.
            expect(() => scene.on('we', () => {})).toThrow('narration: scene "intro": the voice says "we" 2 times: in beat 0 at 1.1 s and in beat 0 at 2 s. Use a longer phrase: "we page" for the one at 1.1 s; "we see" for the one at 2 s')
            expect(() => scene.after('the', () => {})).toThrow('the voice says "the" 2 times: in beat 0 at 2.6 s and in beat 1 at 4.1 s. Use a longer phrase: "the alert" for the one at 2.6 s; "the model" for the one at 4.1 s. Or name the beat: the option `beat` of show, showWords, hide and swap, and the last argument of on, after and cue')
            expect(() => scene.cue('we', 0)).toThrow('the voice says "we" 2 times: in beat 0 at 1.1 s and in beat 0 at 2 s. Use a longer phrase: "we page" for the one at 1.1 s; "we see" for the one at 2 s')
            expect(scene.cue('we see').start).toBeCloseTo(scene.cue('when we').start + 0.3, 6)
            // Each way that the message names works.
            scene.on('we see', () => built.push(s.time))
            scene.on('the', () => built.push(s.time), 0, 1)
            expect(scene.cue('the', 0).start).toBeCloseTo(2.6, 6)
        }))
        expect(built[0]).toBeCloseTo(2, 6)
        expect(built[1]).toBeCloseTo(4.1, 6)
    })

    it('builds on a phrase at the time the voice reaches it', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const scene = narration(s, timing, { lead: 2 }).scene('intro')
            scene.on('page', () => s.play(fadeIn(circle(50)), { duration: 0.5 }), -0.2)
        }))
        expect(compiled.clips.some((clip) => Math.abs(clip.t0 - 4) < 1e-9 && Math.abs(clip.t1 - 4.5) < 1e-9)).toBe(true)
    })

    it('takes the cues that a timing declares, with no shell: a scene names the id, and a cue that drives nothing stops the build', async () => {
        const declared: NarrationTiming = { scenes: [{ ...timing.scenes[0]!, beats: [{ ...timing.scenes[0]!.beats[0]!, cues: [{ id: 'page', phrase: 'should we page', data: 7 }] }, timing.scenes[0]!.beats[1]!] }, timing.scenes[1]!] }
        let built = -1
        await compileFilm(film({ fps: 10 }, (s) => {
            const scene = narration(s, declared, { lead: 2 }).scene('intro')
            expect(scene.cues).toEqual([{ id: 'page', phrase: 'should we page', beat: 0, data: 7 }])
            scene.on('page', () => { built = s.time })
        }))
        expect(built).toBeCloseTo(3.8, 6)
        const unused = compileFilm(film({ fps: 10 }, (s) => { narration(s, declared, { lead: 2 }).scene('intro') }))
        await expect(unused).rejects.toThrow(`narration: 1 cue that the script declares drives nothing in the film: scene "intro": page. Use each one in its scene, such as c.show('page', nodes), or remove it from the script`)
        // A film that does not ask for the scene does not build it, so its cues are not counted.
        await expect(compileFilm(film({ fps: 10 }, (s) => { narration(s, declared, { lead: 2 }).scene('model') }))).resolves.toBeDefined()
    })

    it('clears nodes and values just before a scene ends', async () => {
        let ring!: ReturnType<typeof circle>, level!: ReturnType<Parameters<Parameters<typeof film>[1]>[0]['value']>
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const scene = narration(s, timing, { lead: 2 }).scene('intro')
            ring = s.add(circle(50))
            level = s.value(1)
            // A dynamic drawing takes its opacity from the value, so a fade of nodes alone would leave it on screen.
            s.add(dynamic(() => (level.value > 0.01 ? circle(20).opacity(level.value) : [])))
            scene.clear([ring, level], 0.3, 0.2)
        }))
        const visible = (time: number) => compiled.frame(time).ops.filter((op) => op.kind === 'path' && Math.max((op as PathOp).fillAlpha, (op as PathOp).strokeAlpha) > 0.01).length
        // The scene ends at 8 seconds. Both are on screen before the clear starts, and gone when it ends.
        expect(visible(7.6)).toBe(2)
        expect(visible(7.95)).toBe(0)
    })

    it('adds a chapter for each titled scene and a caption for each spoken line', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            narration(s, timing, { lead: 2, gap: 0.5 })
        }))
        // The first chapter covers the opening, so a player's timeline has no gap.
        expect(compiled.chapters).toEqual([{ title: 'The problem', time: 0 }, { title: 'The model', time: 8.5 }])
        expect(compiled.captions.map((cue) => cue.text)).toEqual(['Latency climbs.', 'Should we page?', 'Qwen 27B decides.', 'One pass.'])
        expect(compiled.captions[0]!.t0).toBe(2)
        expect(compiled.captions[1]!.t1).toBeCloseTo(5, 6)
        const quiet = await compileFilm(film({ fps: 10 }, (s) => {
            narration(s, timing, { captions: false, chapters: false })
        }))
        expect(quiet.chapters).toEqual([])
        expect(quiet.captions).toEqual([])
    })

    it('splits captions by sentence and by length, and keeps a decimal number whole', () => {
        expect(captionLines('The demo uses Nova 3.8. It runs once.')).toEqual(['The demo uses Nova 3.8.', 'It runs once.'])
        expect(captionLines('one two three four five six', 12)).toEqual(['one two', 'three four', 'five six'])
    })

    it.each([
        ['Acme.io runs Nova.js. Comet.js too!', ['Acme.io runs Nova.js.', 'Comet.js too!']],
        ['Acme.io release 22.23.4 uses Nova.js 1.25.0. Values: 3.8, 0.17 and .5.', ['Acme.io release 22.23.4 uses Nova.js 1.25.0.', 'Values: 3.8, 0.17 and .5.']],
        ["In the '80s, then the 1990s... Really?! Yes!", ["In the '80s, then the 1990s...", 'Really?!', 'Yes!']],
        ['.Env, "Acme.js", (Nova.io): keep all punctuation.', ['.Env, "Acme.js", (Nova.io): keep all punctuation.']],
        ['... ?! .', ['...', '?!', '.']],
        ['\tFirst.\nSecond?  Third!\r\nAn unfinished sentence', ['First.', 'Second?', 'Third!', 'An unfinished sentence']],
        ['', []],
        [' \n\t ', []],
    ] as const)('preserves tokens and punctuation when splitting %j', (text, expected) => {
        expect(captionLines(text)).toEqual(expected)
    })

    it.each(productCaptionSamples)('preserves every token of a synthetic product caption when wrapping: %s', (text) => {
        for (const length of [12, 40, 74, 1000]) {
            const lines = captionLines(text, length)
            expect(lines.flatMap((line) => line.split(' '))).toEqual(text.split(' '))
            expect(lines.every((line) => line.length <= length || !line.includes(' '))).toBe(true)
        }
    })

    it.each(['narration', 'narrated'])('preserves synthetic product captions through %s and their timing', async (caller) => {
        const timing: NarrationTiming = { lead: 1, scenes: [{ id: 'captions', beats: productCaptionSamples.map((say) => ({ say, duration: 3 })) }] }
        const compiled = await compileFilm(caller === 'narration'
            ? film({}, (s) => { narration(s, timing) })
            : narrated({ timing, scenes: { captions: () => {} } }))
        expect(compiled.captions.flatMap((cue) => cue.text.split(' '))).toEqual(productCaptionSamples.flatMap((text) => text.split(' ')))
        expect(compiled.captions[0]!.t0).toBe(1)
        expect(compiled.captions.at(-1)!.t1).toBeCloseTo(7, 6)
        expect(compiled.captions.every((cue) => cue.t1 > cue.t0)).toBe(true)
        for (let i = 1; i < compiled.captions.length; i++) expect(compiled.captions[i]!.t0).toBeCloseTo(compiled.captions[i - 1]!.t1, 6)
    })
})

describe('the marks of a picture for its sound', () => {
    it('marks the time of the stage where the call is, with the place that the camera shows, and follows a thing that moves', async () => {
        const compiled = await compileFilm(film({ fps: 60 }, (s) => {
            const scene = narration(s, timing, { lead: 2 }).scene('intro')
            const die = circle(50).at(-800, 0)
            s.add(die)
            scene.on('Should', () => {
                scene.mark('flies', { at: die, seconds: 0.5 })
                s.play(to(die, (node) => node.at(480, 100)), { duration: 0.5 })
                // After a play, the mark is at the end of it.
                scene.mark('lands', { at: die })
                scene.mark('rolls', { at: [-960, 200], offset: 0.25 })
            })
            // The camera moves after the marks in the scene, and before them in the film.
            s.at(0.1, () => s.focus([480, 0], { zoom: 2, duration: 0.2 }))
            scene.mark('starts')
        }))
        const [starts, flies, lands, rolls] = compiled.soundMarks()
        expect(starts).toEqual({ name: 'starts', scene: 'intro', time: 0 })
        expect(flies).toMatchObject({ name: 'flies', scene: 'intro', time: 3.8, seconds: 0.5 })
        const places = flies!.x as number[]
        expect(places).toHaveLength(16)
        // At 480, the thing is in the middle of what the camera shows. A place that is far outside is at the edge.
        expect(places[0]).toBe(-1.5)
        expect(places.at(-1)).toBeCloseTo(0, 2)
        for (let i = 1; i < places.length; i++) expect(places[i]).toBeGreaterThanOrEqual(places[i - 1]!)
        expect(lands).toMatchObject({ name: 'lands', time: 4.3 })
        expect(lands!.x).toBeCloseTo(0, 2)
        expect(rolls).toMatchObject({ time: 4.55, x: -1.5 })
        // The marks change nothing in the picture, and nothing in the length of the film.
        expect(compiled.duration).toBeCloseTo(10.4, 6)
    })

    it('places a node that is pinned to the screen, a point of a 3D scene, and a function of the time', async () => {
        const compiled = await compileFilm(film({ fps: 60 }, (s) => {
            const scene = narration(s, timing, { lead: 2 }).scene('intro')
            const badge = circle(30).at(720, -400), holder = group(circle(20).at(100, 0)).at(480, 0).pin()
            const view = scene3d({ unit: 100, phi: Math.PI / 2, theta: -Math.PI / 2 })
            badge.pin()
            s.add(badge, holder, view)
            s.at(0.1, () => s.focus([480, 0], { zoom: 2, duration: 0.2 }))
            s.at(1, () => {
                scene.mark('badge', { at: badge })
                scene.mark('inner', { at: holder.children[0]! })
                scene.mark('third', { at: [960, 0, 40] })
                scene.mark('solid', { at: () => view.stagePoint([4.8, 0, 0]) })
                scene.mark('swings', { at: (time) => [480 + 480 * (time - 1), 0], seconds: 1 })
                scene.mark('behind', { at: (time) => (time < 1.5 ? [960, 0] : null), seconds: 1 })
            })
        }))
        const at = Object.fromEntries(compiled.soundMarks().map((mark) => [mark.name, mark.x]))
        // The camera does not move what is pinned to the screen. It moves a point of the stage.
        expect(at['badge']).toBeCloseTo(0.75, 2)
        expect(at['inner']).toBeCloseTo(580 / 960, 2)
        expect(at['third']).toBeCloseTo(1, 2)
        expect(at['solid']).toBeCloseTo(0, 2)
        expect((at['swings'] as number[])[0]).toBeCloseTo(0, 2)
        expect((at['swings'] as number[]).at(-1)).toBeCloseTo(1, 2)
        // What goes behind the camera is heard where it was.
        expect((at['behind'] as number[]).at(-1)).toBeCloseTo(1, 2)
    })

    it('says which mark has no place, or is after the end of the film', async () => {
        const marks = async (call: (s: Parameters<Parameters<typeof film>[1]>[0], c: ReturnType<ReturnType<typeof narration>['scene']>) => void) => (await compileFilm(film({ fps: 10 }, (s) => call(s, narration(s, timing, { lead: 2 }).scene('intro'))))).soundMarks()
        await expect(marks((_, c) => c.mark('late', { offset: 500 }))).rejects.toThrow('The mark "late" of the scene "intro" is at 500 s, after the end of the film at 10.4 s')
        await expect(marks((_, c) => c.mark('ghost', { at: circle(20) }))).rejects.toThrow('The mark "ghost" of the scene "intro": the node of its place is never on the stage')
        await expect(marks((_, c) => c.mark('wrong', { at: () => [Number.NaN, 0] }))).rejects.toThrow('The mark "wrong" of the scene "intro": the place at 0 s is [null,0]')
    })

    it('stops for a name, a place or an option that the sound cannot use', async () => {
        const wrong = (call: (scene: ReturnType<ReturnType<typeof narration>['scene']>) => unknown) => compileFilm(film({ fps: 10 }, (s) => { call(narration(s, timing, { lead: 2 }).scene('intro')) }))
        await expect(wrong((c) => c.mark('the die lands'))).rejects.toThrow('mark: the name is "the die lands". Give a name with letters, digits, hyphens and underscores')
        await expect(wrong((c) => c.mark('lands', { sound: 'die' } as never))).rejects.toThrow('mark has no option "sound". Its options are: at, seconds, offset. The sound of a mark is in film.json')
        await expect(wrong((c) => c.mark('lands', { at: 'die' as never }))).rejects.toThrow('mark: at is "die". Give a node, a block of the layout, a point such as [-600, 0], or a function')
        await expect(wrong((c) => c.mark('lands', { at: null as never }))).rejects.toThrow('mark: at is null, which stagePoint gives for a point behind the camera. Give a function that gives its point')
        await expect(wrong((c) => c.mark('lands', { at: scene3d() }))).rejects.toThrow('mark: at is a 3D scene, and that is the whole picture. Give a function that gives its point: { at: () => view.stagePoint([0, 0, 1]) }')
        await expect(wrong((c) => c.mark('lands', { at: vector3d([0, 0, 0], [1, 0, 0]) }))).rejects.toThrow('mark: at is a part of a 3D scene')
        await expect(wrong((c) => c.mark('lands', { at: rig3d([]) as never }))).rejects.toThrow('mark: at is a part of a 3D scene')
        await expect(wrong((c) => c.mark('lands', { seconds: 0 }))).rejects.toThrow('mark: seconds is 0')
        await expect(wrong((c) => c.mark('lands', { offset: -0.5 }))).rejects.toThrow('mark: an offset of -0.5 is before the start of the film: the call is at 0 s. Give an offset of 0 or more')
        // A list of nodes is not its thousands of numbers.
        const solid = vector3d([0, 0, 0], [1, 0, 0])
        await expect(wrong((c) => c.mark('lands', { at: [solid] as never }))).rejects.toThrow(/mark: at is a list of 1 thing, and a place is one thing\. Give a node, .{1,120}$/)
        await expect(wrong((c) => c.mark('lands', [solid] as never))).rejects.toThrow(/mark: the options are a list of 1 thing, and a place is one thing\. Give an object/)
        await expect(wrong((c) => c.mark('lands', { at: [1, 2, 3, 4] as never }))).rejects.toThrow('mark: at is [1,2,3,4]. Give a node')
    })
})

describe('the times of captions', () => {
    const at = (text: string, start: number) => ({ text, start, end: start + 0.2 })
    const cues = async (say: string, words: { text: string; start: number; end: number }[], duration = 10, captionLength?: number) => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => { narration(s, { lead: 1, scenes: [{ id: 'one', beats: [{ say, duration, words }] }] }, captionLength ? { captionLength } : {}) }))
        return compiled.captions.map((cue) => [cue.text, Math.round((cue.t0 - 1) * 100) / 100, Math.round((cue.t1 - 1) * 100) / 100])
    }

    it('changes a caption on the word that the next line starts with, and covers the beat', async () => {
        expect(await cues('No. This one sentence is a very long one.', [at('No.', 0.3), at('This', 4), at('one', 4.4), at('sentence', 4.8), at('is', 5.2), at('a', 5.4), at('very', 5.6), at('long', 6), at('one.', 6.4)]))
            .toEqual([['No.', 0, 4], ['This one sentence is a very long one.', 4, 10]])
        // A line that is too long breaks at a word, and the next line starts with that word and not with an equal one.
        expect(await cues('the cat and the dog and the bird', ['the', 'cat', 'and', 'the', 'dog', 'and', 'the', 'bird'].map((word, i) => at(word, i)), 10, 12))
            .toEqual([['the cat and', 0, 3], ['the dog and', 3, 6], ['the bird', 6, 10]])
    })

    it('finds the word where the voice says what the script writes in another way', async () => {
        // "800" is two spoken words, and "AMD" is three.
        expect(await cues('It costs less. 800 people left.', [at('It', 0), at('costs', 0.5), at('less.', 1), at('eight', 2), at('hundred', 2.4), at('people', 3), at('left.', 3.5)]))
            .toEqual([['It costs less.', 0, 2], ['800 people left.', 2, 10]])
        expect(await cues('It was 2005. People left.', [at('It', 0), at('was', 0.5), at('two', 1), at('thousand', 1.4), at('five.', 1.8), at('People', 3), at('left.', 3.5)]))
            .toEqual([['It was 2005.', 0, 3], ['People left.', 3, 10]])
        expect(await cues('AMD. 27B.', [at('A', 0), at('M', 0.5), at('D', 1), at('twenty seven B', 3)])).toHaveLength(2)
        // A dash has no word of its own. One timed word can hold several spoken ones.
        expect(await cues('Yes - no. Twenty seven B decides.', [at('Yes', 0), at('no.', 1), at('twenty seven B', 2), at('decides.', 4)]))
            .toEqual([['Yes - no.', 0, 2], ['Twenty seven B decides.', 2, 10]])
        expect(await cues("Don't. It's 3.5, déjà vu.", [at('Don’t.', 0), at("It's", 2), at('3.5,', 3), at('DÉJÀ', 4), at('vu.', 5)])).toEqual([["Don't.", 0, 2], ["It's 3.5, déjà vu.", 2, 10]])
    })

    it('takes the place with the fewest breaks, and the longest pause between two words that the voice says in another way', async () => {
        expect(await cues('It uses DMA. A value.', ['It', 'uses', 'D', 'M', 'A.', 'A', 'value.'].map((word, i) => at(word, i)))).toEqual([['It uses DMA.', 0, 5], ['A value.', 5, 10]])
        // A match that takes the first word it finds would lose the rest.
        expect(await cues('The end. And the start of it.', [at('The', 0), at('end.', 1), at('And', 2), at('the', 3), at('start', 4), at('of', 5), at('it.', 6)])).toEqual([['The end.', 0, 2], ['And the start of it.', 2, 10]])
        expect(await cues('b a b c. D.', [at('a', 1), at('b', 2), at('c.', 3), at('d.', 5)])).toEqual([['b a b c.', 0, 5], ['D.', 5, 10]])
        expect(await cues('In 2005. AMD left.', [at('In', 0), at('two', 0.3), at('thousand', 0.6), at('five.', 0.9), at('A', 2), at('M', 2.3), at('D', 2.6), at('left.', 3)])).toEqual([['In 2005.', 0, 2], ['AMD left.', 2, 10]])
        // With no end of a sentence between them, the two share the words.
        expect(await cues('we saw 300 400 left', [at('we', 0), at('saw', 1), at('three', 2), at('hundred', 2.5), at('four', 3), at('hundred', 3.5), at('left', 4)], 10, 10)).toEqual([['we saw 300', 0, 3], ['400 left', 3, 10]])
        expect(await cues('Oui. Évidemment, non.', [at('Oui.', 0), at('ÉVIDEMMENT,', 2), at('non.', 3)])).toEqual([['Oui.', 0, 2], ['Évidemment, non.', 2, 10]])
        expect(await cues('Wait. ... Then go.', [at('Wait.', 0), at('Then', 3), at('go.', 4)])).toEqual([['Wait.', 0, 0.05], ['...', 0.05, 3], ['Then go.', 3, 10]])
    })

    it('reads a timed sentence, and a list that has only some of the words', async () => {
        const sentence = [{ text: 'One two three four. Five six seven eight. Nine ten eleven twelve.', start: 0, end: 9 }]
        expect(await cues('One two three four. Five six seven eight. Nine ten eleven twelve.', sentence)).toEqual([['One two three four.', 0, 3], ['Five six seven eight.', 3, 6], ['Nine ten eleven twelve.', 6, 10]])
        const found = await cues('One two three four. Five six seven eight. Nine ten eleven twelve.', [at('One', 0), at('two', 0.4)])
        found.forEach((cue) => expect((cue[2] as number) - (cue[1] as number)).toBeGreaterThan(2))
    })

    it('shares the time by length when the words have no times, and gives each caption a time of its own', async () => {
        expect(await cues('Four. Eight of it.', [])).toEqual([['Four.', 0, 2.94], ['Eight of it.', 2.94, 10]])
        // Two lines that start with words at one time, or at the end of the beat.
        for (const words of [[at('One.', 0), at('Two.', 0), at('Three.', 0)], [at('One.', 4.8), at('Two.', 4.8), at('Three.', 4.8)], [at('Quite', 1), at('different', 2)]]) {
            const found = await cues('One. Two. Three.', words, 5)
            expect(found.map((cue) => cue[0])).toEqual(['One.', 'Two.', 'Three.'])
            expect(found[0]![1]).toBe(0)
            expect(found[2]![2]).toBe(5)
            found.forEach((cue) => expect(cue[2] as number).toBeGreaterThan(cue[1] as number))
        }
    })
})

describe('chapters and captions in an MP4', () => {
    it('writes chapters that start at zero and end where the next one starts', () => {
        const meta = chapterMetadata('A = B; a film', [{ title: 'Second', time: 4 }, { title: 'First', time: 0.3 }, { title: 'Too late', time: 12 }], 10)
        expect(meta).toContain('title=A \\= B\\; a film')
        expect(meta).toContain('START=0\nEND=4000\ntitle=First')
        expect(meta).toContain('START=4000\nEND=10000\ntitle=Second')
        expect(meta).not.toContain('Too late')
    })

    it('writes captions as SubRip, clipped to the video', () => {
        expect(captionsToSrt([{ t0: 3661.5, t1: 3663, text: 'late' }, { t0: -1, t1: 1.25, text: ' first ' }, { t0: 2, t1: 2, text: 'empty span' }], 3662)).toBe(
            '1\n00:00:00,000 --> 00:00:01,250\nfirst\n\n2\n01:01:01,500 --> 01:01:02,000\nlate\n',
        )
        expect(captionsToSrt([], 10)).toBe('')
    })
})

// A 3 by 2 PNG, enough to carry a size.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGP4z8DwH4YZkDkAm34L9XKwuTwAAAAASUVORK5CYII='

describe('image', () => {
    it('reads the size of a PNG data URL and centers the picture', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            s.add(image(PNG, { width: 300 }).at(100, 50))
            s.wait(1)
        }))
        const op = compiled.frame(0.5).ops.find((entry) => entry.kind === 'image') as ImageOp
        expect(op.image).toMatchObject({ width: 300, height: 200 })
        // The top left corner sits half a picture away from the node's position, in canvas pixels.
        expect(op.matrix[4]).toBeCloseTo(compiled.width / 2 + 100 - 150, 6)
        expect(op.matrix[5]).toBeCloseTo(compiled.height / 2 + 50 - 100, 6)
    })

    it('uses the natural size without options, and asks for a size it cannot read', () => {
        expect(image(PNG)).toMatchObject({ width: 3, height: 2 })
        expect(() => image('https://example.com/logo.webp', { width: 200 })).toThrow('needs both width and height')
        expect(image('https://example.com/logo.webp', { width: 200, height: 80 })).toMatchObject({ width: 200, height: 80 })
    })
})

describe('3D marks on a surface', () => {
    const fills = (ops: readonly unknown[], rgb: readonly [number, number, number]) => (ops as PathOp[]).map((op, index) => ({ op, index })).filter(({ op }) => {
        const fill = op.fill as readonly number[] | null
        return op.kind === 'path' && Array.isArray(fill) && Math.abs(fill[0]! - rgb[0]) < 2 && Math.abs(fill[1]! - rgb[1]) < 2 && Math.abs(fill[2]! - rgb[2]) < 2
    })

    it('draws a biased point and the head of an arrow on top after the surface they rest on', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const scene = s.add(scene3d({ fog: 0 }))
            scene.add(surface(() => 0, { resolution: 6, color: '#202020', shaded: false }))
            // Just under the surface: without a bias, the faces would cover both marks.
            scene.add(point3d([0, 0, -0.2], { color: '#ff0000', bias: 100 }))
            scene.add(vector3d([0, 0, -0.2], [1, 0, -0.2], { color: '#00ff00', onTop: true }))
            s.wait(1)
        }))
        const ops = compiled.frame(0.5).ops
        const faces = fills(ops, [32, 32, 32])
        const lastFace = Math.max(...faces.map((entry) => entry.index))
        expect(faces.length).toBe(36)
        expect(fills(ops, [255, 0, 0])[0]!.index).toBeGreaterThan(lastFace)
        expect(fills(ops, [0, 255, 0])[0]!.index).toBeGreaterThan(lastFace)
    })

    it('cuts a trail into pieces along the part where the point moved', async () => {
        const compiled = await compileFilm(film({ fps: 10 }, (s) => {
            const x = s.value(0)
            const scene = s.add(scene3d())
            scene.add(trail3d(() => [x.value, 0, 0], 0, 100, { color: '#ff0000' }))
            // The point waits for most of the trail's life, then moves.
            s.wait(60)
            s.play(x.to(3, { duration: 2, ease: (t: number) => t }))
        }))
        const pieces = (compiled.frame(62).ops as PathOp[]).filter((op) => op.kind === 'path' && op.strokeAlpha > 0)
        // Sixty samples of movement give thirty pieces. Before, the wait took nearly all of them.
        expect(pieces.length).toBeGreaterThanOrEqual(30)
    })
})
