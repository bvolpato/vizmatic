import { spawnSync } from 'child_process'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import React from 'react'
import { measureTruePeak } from '../src/audio-peak'
import { defineAnimation, hold, tween, type AnimationFrameContext } from '../src/timeline'
import { joinVideoParts, renderAnimationVideo, renderRgbaVideo, resolveH264Encoder, videoFrameSchedule, type RgbaVideoOptions } from '../src/video'
import { aacWaveformError, soundThatACodecRaises, syntheticAacFixture, writeFfmpegWithoutPns } from './aac-fixture'

const tempDirs: string[] = []
const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { encoding: 'utf8' }).status === 0
const hasFfprobe = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' }).status === 0

afterEach(async () => {
    await Promise.all(tempDirs.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function tempDirectory(): Promise<string> {
    const directory = await mkdtemp(join(tmpdir(), 'vizmatic-video-test-'))
    tempDirs.push(directory)
    return directory
}

describe('RGBA video export', () => {
    it.skipIf(!hasFfmpeg)('encodes held RGBA frames at the same CFR timestamps as raw input', async () => {
        const directory = await tempDirectory()
        for (const count of [1, 2, 56]) {
            const options = { width: 64, height: 48, fps: 30, duration: count * 1000 / 30, threads: 2, preset: 'veryfast', crf: 16 }
            const change = (index: number) => index === 0 || index === 1 || index === 19
            // Reuse the backing store even for changed pictures. Object identity cannot prove a hold.
            const pixels = Buffer.alloc(options.width * options.height * 4)
            const paint = ({ index }: { index: number }) => {
                if (change(index)) pixels.fill(index === 1 ? 241 : index === 19 ? 92 : 40)
                return pixels
            }
            const raw = join(directory, 'raw-' + count + '.mp4')
            const sparse = join(directory, 'sparse-' + count + '.mp4')
            await renderRgbaVideo(paint, { ...options, outputPath: raw })
            const calls: number[] = []
            const result = await renderRgbaVideo(paint, {
                ...options, outputPath: sparse,
                frameIsRepeat: ({ index }) => {
                    calls.push(index)
                    return index === 0 || !change(index)
                },
            })
            expect(calls).toEqual(Array.from({ length: count }, (_, index) => index))
            expect(result.rgbaPackets).toBe(count === 56 ? 7 : count)
            expect(await readFile(sparse)).toEqual(await readFile(raw))
        }
    })

    it.skipIf(!hasFfmpeg)('compares only consecutive requested frames across reused RGBA views', async () => {
        const directory = await tempDirectory()
        const count = 56
        const options = { width: 64, height: 48, fps: 30, duration: count * 1000 / 30, threads: 2 }
        const size = options.width * options.height * 4
        const storage = new Uint8Array(size + 2)
        const paint = ({ index }: { index: number }) => {
            // Change the view offset and both adjacent bytes while reusing the same storage.
            storage.fill(index)
            const view = storage.subarray(index % 2, index % 2 + size)
            view.fill(index === 4 ? 200 : index >= 22 ? 125 : 42)
            return view
        }
        const raw = join(directory, 'raw.mp4')
        const sparse = join(directory, 'compared.mp4')
        await renderRgbaVideo(paint, { ...options, outputPath: raw })
        const result = await renderRgbaVideo(paint, {
            ...options, outputPath: sparse,
            frameIsRepeat: ({ index }) => index === 4 ? false : index === 9 ? true : 'compare',
        })
        // Write frames 0, 4, 5, 10, 22, 38, 54 and the endpoint.
        expect(result.rgbaPackets).toBe(8)
        expect(await readFile(sparse)).toEqual(await readFile(raw))
    })

    it('schedules rounded frames without duplicating the final endpoint', () => {
        const frames = [...videoFrameSchedule(250, 10)]

        expect(frames.map(({ index, count, time, duration, progress }) => ({
            index, count, time, duration, progress,
        }))).toEqual([
            { index: 0, count: 3, time: 0, duration: 300, progress: 0 },
            { index: 1, count: 3, time: 100, duration: 300, progress: 1 / 3 },
            { index: 2, count: 3, time: 200, duration: 300, progress: 2 / 3 },
        ])
        expect(frames.at(-1)?.time).toBeLessThan(frames.at(-1)?.duration ?? 0)
    })

    it('rejects invalid dimensions and frame rates before starting FFmpeg', async () => {
        const outputPath = join(tmpdir(), 'vizmatic-invalid-video.mp4')
        const renderFrame = () => new Uint8Array(4)

        await expect(renderRgbaVideo(renderFrame, {
            width: 3, height: 2, duration: 100, outputPath,
        })).rejects.toThrow('width must be a positive even integer')
        await expect(renderRgbaVideo(renderFrame, {
            width: 2, height: 2, duration: 100, fps: 121, outputPath,
        })).rejects.toThrow('fps must be an integer between 1 and 120')
        await expect(renderRgbaVideo(renderFrame, {
            width: 2, height: 2, duration: 1, fps: 30, outputPath,
        })).rejects.toThrow('duration must round to at least one frame')
    })

    it.skipIf(!hasFfmpeg)('falls back before drawing and preserves an existing file when hardware is required', async () => {
        const directory = await tempDirectory()
        const ffmpegPath = join(directory, 'ffmpeg')
        await writeFile(ffmpegPath, '#!/bin/sh\ncase " $* " in *" -f lavfi "*) exit 1;; esac\nexec ffmpeg "$@"\n', { mode: 0o755 })
        const outputPath = join(directory, 'fallback.mp4')
        const options = { width: 64, height: 64, fps: 30, duration: 100, outputPath, ffmpegPath, h264Encoder: 'videotoolbox' as const }
        const indices: number[] = []
        const paint = ({ index }: { index: number }) => {
            indices.push(index)
            return new Uint8Array(64 * 64 * 4)
        }
        const output = await renderRgbaVideo(paint, options)
        expect(output.h264Encoder).toBe('libx264')
        expect(indices).toEqual([0, 1, 2])
        const previous = await readFile(outputPath)
        await expect(renderRgbaVideo(paint, { ...options, requireH264Encoder: true })).rejects.toThrow('unavailable')
        await expect(renderRgbaVideo(paint, { ...options, width: 65 })).rejects.toThrow('positive even integer')
        await expect(renderRgbaVideo(paint, { ...options, codec: 'vp9' })).rejects.toThrow('only to H.264')
        expect(indices).toEqual([0, 1, 2])
        expect(await readFile(outputPath)).toEqual(previous)
    })

    it.skipIf(!hasFfmpeg)('rejects a successful encoder that omitted a middle picture and keeps the previous movie', async () => {
        const directory = await tempDirectory()
        const fixture = join(directory, 'missing.mp4')
        // Preserve the duration and the other five timestamps when picture 3 is missing.
        const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=64x64:r=30:d=0.2',
            '-vf', "select='not(eq(n,3))'", '-fps_mode', 'passthrough', '-c:v', 'libx264', fixture])
        expect(made.status).toBe(0)
        const ffmpegPath = join(directory, 'ffmpeg')
        await writeFile(ffmpegPath, [
            '#!/bin/sh', 'case " $* " in', '*" -f lavfi "*) exit 0;;',
            '*" -f rawvideo "*) cat >/dev/null; for output do :; done; cp "$(dirname "$0")/missing.mp4" "$output";;',
            '*) exec ffmpeg "$@";;', 'esac',
        ].join('\n'), { mode: 0o755 })
        const outputPath = join(directory, 'previous.mp4')
        await writeFile(outputPath, 'previous movie')
        const indices: number[] = []
        await expect(renderRgbaVideo(({ index }) => {
            indices.push(index)
            return new Uint8Array(64 * 64 * 4)
        }, { width: 64, height: 64, fps: 30, duration: 200, outputPath, ffmpegPath, h264Encoder: 'videotoolbox' }))
            .rejects.toThrow('expected 6 frames at 30 fps, found 5; missing frame 3')
        expect(indices).toEqual([0, 1, 2, 3, 4, 5])
        expect(await readFile(outputPath, 'utf8')).toBe('previous movie')
        expect((await readdir(directory)).sort()).toEqual(['ffmpeg', 'missing.mp4', 'previous.mp4'])
    })

    it.skipIf(!hasFfmpeg || !hasFfprobe)('encodes the negotiated hardware format with its requested frame clock and color tags', async ({ skip }) => {
        const format = { width: 320, height: 180, fps: 30 }
        if (await resolveH264Encoder('videotoolbox', 'ffmpeg', format) !== 'videotoolbox') return skip()
        const outputPath = join(await tempDirectory(), 'hardware.mp4')
        const out = await renderRgbaVideo(({ index }) => new Uint8Array(320 * 180 * 4).fill(index * 32), {
            ...format, duration: 200, outputPath, h264Encoder: 'videotoolbox', requireH264Encoder: true,
        })
        expect(out.h264Encoder).toBe('videotoolbox')
        const info = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', outputPath], { encoding: 'utf8' })
        expect(info.status).toBe(0)
        expect(JSON.parse(info.stdout).streams[0]).toMatchObject({
            codec_name: 'h264', profile: 'High', width: 320, height: 180, r_frame_rate: '30/1',
            color_space: 'bt709', color_transfer: 'bt709', color_primaries: 'bt709', nb_read_frames: '6',
        })
    }, 30_000)

    it.skipIf(!hasFfmpeg || !hasFfprobe).for([false, true])('preserves the full AAC track in a captioned VideoToolbox export (sparse frames: %s)', { timeout: 60_000 }, async (sparse, { skip }) => {
        const format = { width: 160, height: 90, fps: 24 }
        if (await resolveH264Encoder('videotoolbox', 'ffmpeg', format) !== 'videotoolbox') return skip()
        const directory = await tempDirectory()
        const audioPath = join(directory, 'tone.wav'), outputPath = join(directory, 'captioned.mp4')
        const tone = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=f=440:r=48000:d=22', audioPath])
        expect(tone.status).toBe(0)
        const pixels = new Uint8Array(format.width * format.height * 4)
        await renderRgbaVideo(() => pixels, {
            ...format, duration: 22_000, audioPath, outputPath, h264Encoder: 'videotoolbox', requireH264Encoder: true,
            frameIsRepeat: sparse ? ({ index }) => index > 0 : undefined,
            captions: [{ t0: 0.125, t1: 3, text: 'First cue' }, { t0: 13, t1: 18.395, text: 'Last cue' }],
        })
        const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,time_base,duration_ts,nb_frames',
            '-of', 'json', outputPath], { encoding: 'utf8' })
        expect(probe.status, probe.stderr).toBe(0)
        expect(JSON.parse(probe.stdout).streams).toEqual([
            expect.objectContaining({ codec_name: 'h264', nb_frames: '528' }),
            expect.objectContaining({ codec_name: 'aac', time_base: '1/48000', duration_ts: 22 * 48_000 }),
            expect.objectContaining({ codec_name: 'mov_text' }),
        ])
    })

    it.skipIf(!hasFfmpeg || !hasFfprobe)('tags BT.709 and keeps colors through a decode', async () => {
        const swatches = [[255, 215, 94], [92, 196, 240], [79, 216, 196], [255, 107, 107]] as const
        const size = 64
        const frame = new Uint8Array(size * size * 4)
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const swatch = swatches[Math.floor(x / (size / 2)) + 2 * Math.floor(y / (size / 2))]!
                frame.set([swatch[0], swatch[1], swatch[2], 255], (y * size + x) * 4)
            }
        }
        const directory = await tempDirectory()
        for (const [codec, name] of [['h264', 'color.mp4'], ['vp9', 'color.webm']] as const) {
            const outputPath = join(directory, name)
            await renderRgbaVideo(() => frame, { width: size, height: size, duration: 200, fps: 15, outputPath, codec, crf: 10 })
            const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,color_space,color_transfer,color_primaries,color_range', '-of', 'json', outputPath], { encoding: 'utf8' })
            expect(JSON.parse(probe.stdout).streams[0]).toMatchObject({ color_range: 'tv', color_space: 'bt709', color_transfer: 'bt709', color_primaries: 'bt709' })
            // A decoder that reads the tags recovers the source colors. The earlier untagged BT.601 output missed by 16.
            const decoded = spawnSync('ffmpeg', ['-v', 'error', '-i', outputPath, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 24 })
            swatches.forEach((swatch, index) => {
                const x = Math.floor(((index % 2) + 0.5) * size / 2), y = Math.floor((Math.floor(index / 2) + 0.5) * size / 2)
                const offset = (y * size + x) * 3
                const worst = Math.max(...swatch.map((value, channel) => Math.abs(decoded.stdout[offset + channel]! - value)))
                expect(worst, `${codec} swatch ${index}`).toBeLessThanOrEqual(4)
            })
        }
    }, 60_000)

    it.skipIf(!hasFfmpeg)('writes a small H.264 MP4 with optional padded AAC audio', async () => {
        const directory = await tempDirectory()
        const outputPath = join(directory, 'lesson.mp4')
        const audioPath = join(directory, 'short-audio.wav')
        const generatedAudio = spawnSync('ffmpeg', [
            '-hide_banner', '-loglevel', 'error', '-y',
            '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.05',
            '-c:a', 'pcm_s16le', audioPath,
        ], { encoding: 'utf8' })
        expect(generatedAudio.status, generatedAudio.stderr).toBe(0)

        const progress: number[] = []
        const reusablePixels = new Uint8Array(64 * 48 * 4)
        const result = await renderRgbaVideo(({ index }) => {
            for (let offset = 0; offset < reusablePixels.length; offset += 4) {
                reusablePixels[offset] = index === 0 ? 30 : 220
                reusablePixels[offset + 1] = 100
                reusablePixels[offset + 2] = 180
                reusablePixels[offset + 3] = 255
            }
            return reusablePixels
        }, {
            width: 64,
            height: 48,
            duration: 250,
            fps: 10,
            outputPath,
            audioPath,
            onProgress: ({ progress: value }) => { progress.push(value) },
        })

        expect(result).toMatchObject({
            width: 64,
            height: 48,
            frameCount: 3,
            duration: 300,
            fps: 10,
            outputPath,
            audioIncluded: true,
        })
        expect(result.bytes).toBeGreaterThan(500)
        expect(progress).toEqual([0, 1 / 3, 2 / 3])
        expect((await readFile(outputPath)).subarray(4, 8).toString('ascii')).toBe('ftyp')

        if (hasFfprobe) {
            const probe = spawnSync('ffprobe', [
                '-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', outputPath,
            ], { encoding: 'utf8' })
            expect(probe.status, probe.stderr).toBe(0)
            const metadata = JSON.parse(probe.stdout) as {
                streams: Array<Record<string, unknown>>
                format: Record<string, string>
            }
            const video = metadata.streams.find((stream) => stream.codec_type === 'video')
            const audio = metadata.streams.find((stream) => stream.codec_type === 'audio')
            expect(video).toMatchObject({
                codec_name: 'h264',
                pix_fmt: 'yuv420p',
                width: 64,
                height: 48,
                nb_read_frames: '3',
            })
            expect(audio).toMatchObject({ codec_name: 'aac', sample_rate: '48000', channels: 2 })
            expect(Number(metadata.format.duration)).toBeCloseTo(0.3, 2)
        }
    }, 30_000)

    it.skipIf(!hasFfmpeg)('preserves synthetic speech-like transients through native AAC', async () => {
        const directory = await tempDirectory()
        const audioPath = join(directory, 'synthetic.wav'), outputPath = join(directory, 'synthetic.mp4')
        const { wav, samples } = syntheticAacFixture()
        await writeFile(audioPath, wav)
        await renderRgbaVideo(() => new Uint8Array(16 * 16 * 4), {
            width: 16, height: 16, duration: 8000, fps: 10, threads: 1, outputPath, audioPath,
        })
        const decoded = spawnSync('ffmpeg', ['-v', 'error', '-i', outputPath, '-map', '0:a:0', '-t', '8', '-f', 'f32le', '-'], { maxBuffer: 8 << 20 })
        expect(decoded.status, decoded.stderr.toString()).toBe(0)
        const error = aacWaveformError(samples, decoded.stdout)
        // Default PNS on FFmpeg 9 produced 0.162 peak error and 0.057 maximum 1 ms RMS error.
        expect(error.peak).toBeLessThan(0.06)
        expect(error.maxMillisecondRms).toBeLessThan(0.025)
    }, 60_000)

    it.skipIf(!hasFfmpeg || !hasFfprobe)('makes a sound lower by what the codec adds to its peaks, before the picture is encoded', async () => {
        const directory = await tempDirectory()
        const audioPath = join(directory, 'noise.wav')
        const limit = await soundThatACodecRaises(audioPath, 4)
        const packets = (path: string) => spawnSync('ffmpeg', ['-v', 'error', '-i', path, '-map', '0:v', '-c', 'copy', '-f', 'framecrc', '-'], { encoding: 'utf8' }).stdout
        const movie = async (name: string, audioPeak?: number, more: Partial<RgbaVideoOptions> = {}) => {
            const outputPath = join(directory, name)
            let shade = 0
            const made = await renderRgbaVideo(() => new Uint8Array(64 * 48 * 4).fill((shade += 11) % 256), {
                width: 64, height: 48, duration: 4000, fps: 10, threads: 1, outputPath, audioPath, audioPeak, title: 'A title',
                chapters: [{ title: 'One', time: 0 }, { title: 'Two', time: 2 }], captions: [{ t0: 1, t1: 3, text: 'a caption' }], ...more,
            })
            return { ...made, peak: (await measureTruePeak('ffmpeg', ['-i', outputPath]))! }
        }
        const same = async (a: string, b: string) => (await readFile(a)).equals(await readFile(b))
        // Without a limit nothing is measured, and the codec is over the peak of the file.
        const plain = await movie('plain.mp4')
        expect(plain.sound).toBeUndefined()
        expect(plain.peak).toBeGreaterThan(limit + 0.05)
        // A limit that the codec keeps leaves the movie as it is, to the byte.
        const under = await movie('under.mp4', Math.ceil(plain.peak) + 1)
        expect(under.sound).toEqual({ truePeak: plain.peak, limit: Math.ceil(plain.peak) + 1 })
        expect(await same(under.outputPath, plain.outputPath)).toBe(true)
        // A limit that only the codec breaks costs some tenths of a decibel of the sound, and no packet of the picture.
        const held = await movie('held.mp4', limit)
        expect(held.sound).toEqual({ limit, truePeak: held.peak, lowered: expect.any(Number) })
        expect(held.sound!.lowered!).toBeGreaterThan(plain.peak - limit)
        expect(held.sound!.lowered!).toBeLessThanOrEqual(0.5)
        expect(held.peak).toBeLessThanOrEqual(limit + 0.05)
        expect(packets(held.outputPath)).toBe(packets(plain.outputPath))
        const tracks = (path: string) => JSON.parse(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_name,channels,sample_rate,nb_frames', '-show_chapters', '-show_entries', 'format_tags=title', '-of', 'json', path], { encoding: 'utf8' }).stdout)
        expect(tracks(held.outputPath)).toEqual(tracks(plain.outputPath))
        // A sound that is over the limit by itself is as its author made it.
        const loud = await movie('loud.mp4', limit - 2)
        expect(loud.sound).toEqual({ truePeak: plain.peak, limit: limit - 2, source: limit })
        expect(await same(loud.outputPath, plain.outputPath)).toBe(true)
        // Movies in parts hold the limit too, with the sound of a movie in one part.
        const part = async (name: string) => ({ path: (await renderRgbaVideo(() => new Uint8Array(64 * 48 * 4), { width: 64, height: 48, duration: 2000, fps: 10, threads: 1, outputPath: join(directory, name) })).outputPath, frames: 20 })
        const parts = [await part('part-a.mp4'), await part('part-b.mp4')]
        const join2 = (audioPeak?: number) => joinVideoParts({ parts, fps: 10, outputPath: join(directory, 'joined.mp4'), audioPath, audioPeak })
        expect((await join2()).sound).toBeUndefined()
        expect((await join2(limit)).sound).toEqual(held.sound)
        // Nothing of a trial stays beside the movies.
        expect((await readdir(directory)).sort()).toEqual(['held.mp4', 'joined.mp4', 'loud.mp4', 'noise.wav', 'part-a.mp4', 'part-b.mp4', 'plain.mp4', 'under.mp4'])
        await expect(movie('wrong.mp4', 2)).rejects.toThrow('audioPeak must be a true peak in dBFS, 0 or less, such as -1.5')
        // A WebM is measured with its own codec, which can add more than is taken from a sound.
        const webm = await movie('held.webm', limit, { codec: 'vp9' })
        expect(webm.sound).toMatchObject({ limit, truePeak: webm.peak })
        expect(webm.peak <= limit + 0.05 || webm.sound!.lowered === undefined).toBe(true)
    }, 180_000)

    it.skipIf(!hasFfmpeg || process.platform === 'win32')('makes the movie with the sound of its file when the trial of a lower sound fails, and leaves nothing when it is stopped', async () => {
        const directory = await tempDirectory()
        const audioPath = join(directory, 'noise.wav'), outputPath = join(directory, 'movie.mp4')
        const limit = await soundThatACodecRaises(audioPath, 4)
        const full = join(directory, 'ffmpeg-full'), slow = join(directory, 'ffmpeg-slow')
        await writeFile(full, `#!/bin/sh\ncase "$*" in *volume=-*) echo "No space left on device" >&2; exit 228;; esac\nexec ffmpeg "$@"\n`, { mode: 0o755 })
        await writeFile(slow, `#!/bin/sh\ncase "$*" in *.m4a) exec sleep 30;; esac\nexec ffmpeg "$@"\n`, { mode: 0o755 })
        const render = (ffmpegPath: string, signal?: AbortSignal) => renderRgbaVideo(() => new Uint8Array(64 * 48 * 4), { width: 64, height: 48, duration: 4000, fps: 10, threads: 1, outputPath, audioPath, audioPeak: limit, ffmpegPath, signal, title: 'A title', captions: [{ t0: 1, t1: 3, text: 'a caption' }] })
        const made = await render(full)
        expect(made.sound).toMatchObject({ limit, source: limit, problem: expect.stringContaining('No space left on device') })
        expect(made.sound).not.toHaveProperty('lowered')
        expect(await measureTruePeak('ffmpeg', ['-i', outputPath])).toBe(made.sound!.truePeak)
        const before = await readFile(outputPath)
        await expect(render(slow, AbortSignal.timeout(1500))).rejects.toThrow(/abort/i)
        expect((await readFile(outputPath)).equals(before)).toBe(true)
        expect((await readdir(directory)).sort()).toEqual(['ffmpeg-full', 'ffmpeg-slow', 'movie.mp4', 'noise.wav'])
    }, 120_000)

    it.skipIf(!hasFfmpeg || !hasFfprobe)('keeps a chapter of some minutes in a movie with captions and sound', async () => {
        const directory = await tempDirectory()
        const outputPath = join(directory, 'long.mp4')
        const audioPath = join(directory, 'tone.wav')
        // Sound at 48 kHz and a caption track, as a narrated film has: the two raise the time scale that FFmpeg 7 and later pick.
        const tone = spawnSync('ffmpeg', [
            '-hide_banner', '-loglevel', 'error', '-y',
            '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.05:sample_rate=48000',
            '-c:a', 'pcm_s16le', audioPath,
        ], { encoding: 'utf8' })
        expect(tone.status, tone.stderr).toBe(0)
        const pixels = new Uint8Array(64 * 48 * 4).fill(255)
        await renderRgbaVideo(() => pixels, {
            width: 64, height: 48, duration: 420_000, fps: 2, outputPath, audioPath,
            title: 'Long',
            chapters: [{ title: 'One', time: 0 }, { title: 'Two', time: 400 }],
            captions: [{ t0: 1, t1: 3, text: 'a caption' }],
        })
        const probe = spawnSync('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', outputPath], { encoding: 'utf8' })
        expect(probe.status, probe.stderr).toBe(0)
        const chapters = (JSON.parse(probe.stdout) as { chapters: Array<{ start_time: string; end_time: string; tags: { title: string } }> }).chapters
        expect(chapters.map((chapter) => [chapter.tags.title, Math.round(Number(chapter.start_time)), Math.round(Number(chapter.end_time))]))
            .toEqual([['One', 0, 400], ['Two', 400, 420]])
    }, 120_000)

    it.skipIf(!hasFfmpeg || !hasFfprobe)('clips MP4 chapters and captions to the video duration in seconds', async () => {
        const directory = await tempDirectory()
        const outputPath = join(directory, 'clipped.mp4')
        const pixels = new Uint8Array(64 * 48 * 4).fill(255)
        await renderRgbaVideo(() => pixels, {
            width: 64, height: 48, duration: 2_000, fps: 10, outputPath,
            title: 'Short',
            chapters: [
                { title: 'Start', time: 0 },
                { title: 'Middle', time: 1 },
                { title: 'OutOfRange', time: 5 },
            ],
            captions: [
                { t0: 0.2, t1: 1.5, text: 'inside' },
                { t0: 10, t1: 12, text: 'past end' },
            ],
        })
        const probe = spawnSync('ffprobe', ['-v', 'error', '-show_chapters', '-of', 'json', outputPath], { encoding: 'utf8' })
        expect(probe.status, probe.stderr).toBe(0)
        const chapters = (JSON.parse(probe.stdout) as { chapters: Array<{ start_time: string; end_time: string; tags: { title: string } }> }).chapters
        expect(chapters.map((chapter) => [chapter.tags.title, Number(chapter.start_time), Number(chapter.end_time)]))
            .toEqual([['Start', 0, 1], ['Middle', 1, 2]])
        const srt = spawnSync('ffmpeg', ['-v', 'error', '-i', outputPath, '-map', '0:s:0', '-f', 'srt', 'pipe:1'], { encoding: 'utf8' })
        expect(srt.status, srt.stderr).toBe(0)
        expect(srt.stdout).toContain('inside')
        expect(srt.stdout).not.toContain('past end')
    }, 60_000)

    it.skipIf(!hasFfmpeg || !hasFfprobe || process.platform === 'win32')('exports AAC with an older encoder and keeps Opus audio in WebM', async () => {
        const directory = await tempDirectory()
        const encoder = join(directory, 'ffmpeg')
        await writeFfmpegWithoutPns(encoder)
        const audioPath = join(directory, 'tone.wav')
        const tone = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2:sample_rate=48000', audioPath])
        expect(tone.status).toBe(0)
        for (const [codec, extension, audioCodec] of [['h264', 'mp4', 'aac'], ['vp9', 'webm', 'opus']] as const) {
            const outputPath = join(directory, `older.${extension}`)
            await renderRgbaVideo(() => new Uint8Array(16 * 16 * 4), {
                width: 16, height: 16, duration: 300, fps: 10, outputPath, audioPath, codec, ffmpegPath: encoder,
            })
            const probe = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels', '-of', 'json', outputPath], { encoding: 'utf8' })
            expect(probe.status, probe.stderr).toBe(0)
            expect(JSON.parse(probe.stdout).streams[0]).toMatchObject({ codec_name: audioCodec, sample_rate: '48000', channels: 2 })
        }
    }, 60_000)

    it.skipIf(process.platform === 'win32')('hands every byte of every frame to the encoder, in order', async () => {
        const directory = await tempDirectory()
        // A stand-in for FFmpeg: it copies its input to its last argument, which is the output path.
        const encoder = join(directory, 'copy-input.sh')
        await writeFile(encoder, '#!/bin/sh\nfor last; do :; done\nexec cat > "$last"\n', { mode: 0o755 })
        // Each frame is larger than the buffers between the two programs, and no two frames are equal.
        const width = 640, height = 360
        const frames = Array.from({ length: 6 }, (_, index) => {
            const frame = new Uint8Array(width * height * 4)
            let state = index + 1
            for (let i = 0; i < frame.length; i++) {
                state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff
                frame[i] = state >> 16
            }
            return frame
        })
        const output = await renderRgbaVideo(({ index }) => frames[index]!, {
            width, height, duration: 600, fps: 10, outputPath: join(directory, 'frames.raw'), ffmpegPath: encoder,
        })
        expect(output.frameCount).toBe(6)
        expect(Buffer.compare(await readFile(output.outputPath), Buffer.concat(frames))).toBe(0)
    }, 30_000)

    it.skipIf(process.platform === 'win32').each([
        ['reads a part of the frames', 'head -c 100000 > /dev/null\n'],
        ['reads nothing', ''],
    ])('reports an encoder that stops when it %s', async (_name, read) => {
        const directory = await tempDirectory()
        const encoder = join(directory, 'stop-early.sh')
        await writeFile(encoder, `#!/bin/sh\n${read}echo "stopped early" >&2\nexit 4\n`, { mode: 0o755 })
        // A frame much larger than the buffers, so that the encoder stops in the middle of a write.
        // Several times: the error that the write reports depends on when the encoder closes its input.
        const frame = new Uint8Array(1920 * 1080 * 4)
        for (let attempt = 0; attempt < 5; attempt++) {
            await expect(renderRgbaVideo(() => frame, {
                width: 1920, height: 1080, duration: 2_000, fps: 10, outputPath: join(directory, 'never.mp4'), ffmpegPath: encoder,
            })).rejects.toThrow(/FFmpeg failed.*stopped early/s)
        }
        expect(await readdir(directory)).toEqual(['stop-early.sh'])
    }, 30_000)

    it.skipIf(!hasFfmpeg)('preserves an existing output when frame rendering fails', async () => {
        const directory = await tempDirectory()
        const outputPath = join(directory, 'lesson.mp4')
        await writeFile(outputPath, 'previous output')

        await expect(renderRgbaVideo(({ index }) => {
            if (index === 1) throw new Error('scene painter failed')
            return new Uint8Array(32 * 24 * 4)
        }, {
            width: 32,
            height: 24,
            duration: 200,
            fps: 10,
            outputPath,
        })).rejects.toThrow('scene painter failed')

        expect(await readFile(outputPath, 'utf8')).toBe('previous output')
        expect(await readdir(directory)).toEqual(['lesson.mp4'])
    }, 30_000)

    it.skipIf(!hasFfmpeg)('ends with the abort error, and leaves no rejection without a handler, when the abort comes before the first frame', async () => {
        const directory = await tempDirectory()
        // Node ends the process on a rejection that nothing handles.
        const unhandled: unknown[] = []
        const note = (reason: unknown) => { unhandled.push(reason) }
        process.on('unhandledRejection', note)
        try {
            for (const delay of [0, 1, 2, 5, 20]) {
                for (let run = 0; run < 20; run++) {
                    const controller = new AbortController()
                    const timer = setTimeout(() => controller.abort(), delay)
                    await expect(renderRgbaVideo(() => new Promise<Uint8Array>(() => {}), {
                        width: 32, height: 24, duration: 1_000, outputPath: join(directory, 'aborted.mp4'), signal: controller.signal,
                    })).rejects.toMatchObject({ name: 'AbortError' })
                    clearTimeout(timer)
                }
            }
            // An abort from inside the frame callback: the signal is aborted before the export waits for the frame.
            for (let run = 0; run < 5; run++) {
                const controller = new AbortController()
                await expect(renderRgbaVideo(() => {
                    controller.abort()
                    return new Promise<Uint8Array>(() => {})
                }, { width: 32, height: 24, duration: 1_000, outputPath: join(directory, 'aborted.mp4'), signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
            }
            // Node reports such a rejection after the work of the current turn of the loop.
            await new Promise((resolvePromise) => setTimeout(resolvePromise, 200))
            expect(unhandled).toEqual([])
        } finally {
            process.off('unhandledRejection', note)
        }
        expect(await readdir(directory)).toEqual([])
    }, 180_000)

    it.skipIf(!hasFfmpeg)('stops FFmpeg and removes its temporary file on abort', async () => {
        const directory = await tempDirectory()
        const outputPath = join(directory, 'lesson.mp4')
        await writeFile(outputPath, 'previous output')
        const controller = new AbortController()
        const pending = renderRgbaVideo(() => new Promise<Uint8Array>(() => {}), {
            width: 32,
            height: 24,
            duration: 10_000,
            outputPath,
            signal: controller.signal,
        })
        setTimeout(() => controller.abort(), 30)

        await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
        expect(await readFile(outputPath, 'utf8')).toBe('previous output')
        expect(await readdir(directory)).toEqual(['lesson.mp4'])
    }, 30_000)
})

describe('typed animation video export', () => {
    it('rejects transparent backgrounds and invalid scaled dimensions', async () => {
        const animation = defineAnimation({ initial: {}, timeline: [hold(100)], render: () => null })
        const options = { width: 64, height: 48, outputPath: join(tmpdir(), 'invalid-animation.mp4') }

        await expect(renderAnimationVideo(animation, { ...options, background: 'transparent' }))
            .rejects.toThrow('MP4 requires an opaque background')
        await expect(renderAnimationVideo(animation, { ...options, background: 'rgba(0, 0, 0, 0.5)' }))
            .rejects.toThrow('MP4 requires an opaque background')
        await expect(renderAnimationVideo(animation, { ...options, scale: 0 }))
            .rejects.toThrow('scale must be a positive finite number')
        await expect(renderAnimationVideo(animation, { ...options, scale: 0.3 }))
            .rejects.toThrow('width must be a positive even integer')
    })

    it.skipIf(!hasFfmpeg)('samples exact 60 fps motion and encodes scaled scenes on an opaque background', async () => {
        const directory = await tempDirectory()
        const contexts: Readonly<AnimationFrameContext>[] = []
        const positions: number[] = []
        const animation = defineAnimation({
            initial: { x: 0 },
            timeline: [hold(25, 'ready'), tween({ x: 40 }, { duration: 75, label: 'move' })],
            render: (state, frame) => {
                positions.push(state.x)
                contexts.push(frame)
                return React.createElement('div', { style: { display: 'flex', width: 64, height: 48 } },
                    React.createElement('div', { style: {
                        display: 'flex', position: 'absolute', left: state.x, top: 12,
                        width: 16, height: 16, backgroundColor: 'rgba(255, 0, 0, 0.5)',
                    } }),
                )
            },
        })
        const outputPath = join(directory, 'motion.mp4')
        const result = await renderAnimationVideo(animation, {
            width: 64, height: 48, scale: 2, fps: 60, background: '#ffffff', outputPath,
        })

        expect(result).toMatchObject({ width: 128, height: 96, frameCount: 6, duration: 100, fps: 60, audioIncluded: false })
        expect(contexts.map((frame) => frame.time)).toEqual(Array.from({ length: 6 }, (_, index) => index * 1_000 / 60))
        expect(contexts[2]).toMatchObject({ index: 2, count: 6, step: 1, label: 'move', fps: 60 })
        expect(contexts[2].delay).toBeCloseTo(1_000 / 60)
        expect(positions[2]).toBeCloseTo(40 / 9)
        expect(positions.at(-1)).toBeLessThan(40)

        const decoded = spawnSync('ffmpeg', [
            '-v', 'error', '-i', outputPath, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1',
        ], { maxBuffer: 128 * 96 * 3 * 7 })
        expect(decoded.status, decoded.stderr.toString()).toBe(0)
        expect(decoded.stdout.byteLength).toBe(128 * 96 * 3 * 6)
        const rgb = (frame: number, x: number, y: number) => [...decoded.stdout.subarray(
            (frame * 128 * 96 + y * 128 + x) * 3,
            (frame * 128 * 96 + y * 128 + x) * 3 + 3,
        )]
        expect(rgb(0, 120, 80).every((channel) => channel >= 245)).toBe(true)
        expect(rgb(0, 16, 36)[1]).toBeLessThan(150)
        expect(rgb(5, 16, 36)[1]).toBeGreaterThan(240)
        expect(rgb(5, 78, 36)[1]).toBeLessThan(150)

        if (hasFfprobe) {
            const probe = spawnSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-of', 'json', outputPath], { encoding: 'utf8' })
            expect(probe.status, probe.stderr).toBe(0)
            expect(JSON.parse(probe.stdout).streams[0]).toMatchObject({
                codec_name: 'h264', pix_fmt: 'yuv420p', width: 128, height: 96, nb_read_frames: '6', r_frame_rate: '60/1',
            })
        }
    }, 30_000)

    it.skipIf(!hasFfmpeg)('reports the overflowing scene timestamp and preserves an existing output', async () => {
        const directory = await tempDirectory()
        const outputPath = join(directory, 'motion.mp4')
        await writeFile(outputPath, 'previous output')
        const animation = defineAnimation({
            initial: { x: 0 },
            timeline: [tween({ x: 100 }, { duration: 200, label: 'move' })],
            render: ({ x }) => React.createElement('div', { style: {
                display: 'flex', position: 'absolute', left: x, width: 32, height: 24, backgroundColor: 'red',
            } }),
        })
        await expect(renderAnimationVideo(animation, { width: 64, height: 48, fps: 10, outputPath }))
            .rejects.toMatchObject({ name: 'CanvasOverflowError', animation: { frameIndex: 1, time: 100, label: 'move' } })
        expect(await readFile(outputPath, 'utf8')).toBe('previous output')
        expect(await readdir(directory)).toEqual(['motion.mp4'])
    }, 30_000)
})
