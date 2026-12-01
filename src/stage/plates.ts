/** Pictures of a far world that are drawn one time and kept beside the film. */
import { access, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { renderFilmFrame } from './export'
import type { FilmDefinition } from './stage'

export interface PlatesOptions {
    /** How wide a picture is, in pixels. Defaults to 2880. What is out of focus needs half of it. */
    width?: number
    /** Set to true to draw all of them again, or give the names of some. Defaults to false: a file that is there stays. */
    again?: boolean | readonly string[]
}

/**
 * Draw the pictures of `farWorld` into a folder: `await renderPlates(new URL('./plates', import.meta.url), { 'hills-day': farWorld.plate({ camera, glsl }), ... })`.
 * What is there stays, so it costs one time. It gives the names that it has drawn.
 */
export async function renderPlates(folder: string | URL, plates: Readonly<Record<string, FilmDefinition>>, options: PlatesOptions = {}): Promise<string[]> {
    for (const key of Object.keys(options)) if (key !== 'width' && key !== 'again') throw new Error(`renderPlates: there is no option ${key}. The options are width and again`)
    const { width = 2880, again = false } = options, names = Object.keys(plates ?? {}), path = typeof folder === 'string' ? folder : fileURLToPath(folder), drawn: string[] = []
    if (names.length === 0) throw new Error("renderPlates: there are no pictures. Give them by their names: { 'hills-day': farWorld.plate({ camera, glsl }) }")
    const wrong = Array.isArray(again) ? again.find((name) => !names.includes(name)) : undefined
    if (wrong !== undefined) throw new Error(`renderPlates: again has ${JSON.stringify(wrong)}, which is no picture. They are ${names.join(', ')}`)
    for (const [name, plate] of Object.entries(plates)) {
        if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error(`renderPlates: ${JSON.stringify(name)} is no name of a file. Give letters, digits, - and _`)
        if (typeof plate?.build !== 'function') throw new Error(`renderPlates: ${name} is ${JSON.stringify(plate)?.slice(0, 60) ?? String(plate)}. Give farWorld.plate({ camera, glsl })`)
        const file = join(path, `${name}.png`), there = await access(file).then(() => true, () => false)
        if (there && !(Array.isArray(again) ? again.includes(name) : again)) continue
        await mkdir(path, { recursive: true })
        await renderFilmFrame(plate, 0, file, { width })
        drawn.push(name)
    }
    return drawn
}
