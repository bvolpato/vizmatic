import { readFile } from 'node:fs/promises'

export interface SoundAbout {
    name: string
    group: string
    description: string
    seconds: number
    lasts?: string
    materials: string[]
    moment?: string
}

/**
 * The sounds, from their one list in `tools/narration/checks.py`. The list is a Python dict with one line for each sound,
 * and comments that name the groups. A line that this does not read stops the build.
 */
export async function readSounds(): Promise<SoundAbout[]> {
    const source = await readFile('tools/narration/checks.py', 'utf8')
    const body = /^SOUND_EFFECTS = \{\n([\s\S]*?)^\}/m.exec(source)?.[1]
    if (!body) throw new Error('The catalog cannot find SOUND_EFFECTS in tools/narration/checks.py. Change readSounds in scripts/catalog/sounds.ts.')
    const sounds: SoundAbout[] = []
    let group = 'Quiet sounds'
    for (const line of body.split('\n').filter(Boolean)) {
        const comment = /^\s*# (.*)\.$/.exec(line)
        if (comment) { group = comment[1]!; continue }
        const match = /^\s*"([a-z-]+)": (\{.*\}),$/.exec(line)
        if (!match) throw new Error(`The catalog cannot read this line of SOUND_EFFECTS in tools/narration/checks.py: ${line.trim()}. Write one sound on one line, as the others are.`)
        const json = match[2]!.replace(/\(((?:"[^"]*",? ?)+)\)/g, (_all, list: string) => `[${list.replace(/, ?$/, '')}]`).replace(/\bTrue\b/g, 'true').replace(/\bFalse\b/g, 'false')
        const about = JSON.parse(json) as { description: string; seconds: number; lasts?: string; materials?: string[]; moment?: string }
        sounds.push({ name: match[1]!, group, description: about.description, seconds: about.seconds, lasts: about.lasts, materials: about.materials ?? [], moment: about.moment })
    }
    return sounds
}

/** The moods of a score: their names from the tools, and what they sound like from the table of the guide. */
export async function readMoods(): Promise<{ name: string; energy: string; sounds: string }[]> {
    const source = await readFile('tools/narration/checks.py', 'utf8')
    const names = [.../^MOODS = \((.*)\)$/m.exec(source)?.[1]?.matchAll(/"([a-z]+)"/g) ?? []].map(([, name]) => name!)
    if (names.length === 0) throw new Error('The catalog cannot find MOODS in tools/narration/checks.py. Change readMoods in scripts/catalog/sounds.ts.')
    const guide = await readFile('docs/guides/narrated-films.md', 'utf8')
    return names.map((name) => {
        const row = new RegExp(`^\\| \`${name}\` \\| ([\\d.]+) \\| (.*) \\|$`, 'm').exec(guide)
        if (!row) throw new Error(`The mood ${name} has no row in the table of moods of docs/guides/narrated-films.md. Add one: | \`${name}\` | 0.5 | What it sounds like. |`)
        return { name, energy: row[1]!, sounds: row[2]! }
    })
}

/** The palettes of `vizmatic sounds bed`. */
export async function readPalettes(): Promise<string[]> {
    const source = await readFile('tools/narration/soundbed.py', 'utf8')
    const body = /^BED_TEXTURES = \{(.*)\}$/m.exec(source)?.[1]
    if (!body) throw new Error('The catalog cannot find BED_TEXTURES in tools/narration/soundbed.py. Change readPalettes in scripts/catalog/sounds.ts.')
    return [...body.matchAll(/"([a-z]+)":/g)].map(([, name]) => name!)
}
