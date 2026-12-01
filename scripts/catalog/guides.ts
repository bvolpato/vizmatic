import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renderMarkdown, splitFrontMatter } from '../site-markdown'

interface Section {
    page: string
    id: string
    heading: string
    text: string
    /** The main guide of a thing comes before one that only uses it. */
    weight: number
}

/** A heading or a name in small letters, in the singular: Boundaries and boundary, namedBox and named boxes. */
const plain = (text: string): string => text.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim().replace(/ies$/, 'y').replace(/(x|ch|sh)es$/, '$1').replace(/(?<!s)s$/, '')

const WEIGHT: Readonly<Record<string, number>> = { objects: 3, animations: 3, 'three-d': 3, shaders: 3, parts: 3, layout: 3, 'text-and-math': 3, tabletop: 1, looks: 2, camera: 2, 'narrated-films': 2, concepts: 1 }

/** Where the guides tell about an export. */
export class GuideLinks {
    private constructor(private readonly sections: readonly Section[]) {}

    static async read(): Promise<GuideLinks> {
        const sections: Section[] = []
        for (const name of (await readdir('docs/guides')).filter((file) => file.endsWith('.md')).sort()) {
            const slug = name.replace(/\.md$/, ''), weight = WEIGHT[slug]
            if (weight === undefined) continue
            const { data, body } = splitFrontMatter(await readFile(join('docs/guides', name), 'utf8'))
            const { headings } = renderMarkdown(body, { fence: () => '' })
            const lines = body.split('\n')
            let at = -1, fenced = false
            for (const line of lines) {
                if (line.startsWith('```')) fenced = !fenced
                if (!fenced && /^#{2,4}\s/.test(line)) {
                    const { id, text } = headings[++at]!
                    sections.push({ page: `docs/${data['slug'] ?? slug}.html`, id, heading: text, text: '', weight })
                } else if (at >= 0) sections[sections.length - 1]!.text += `${line}\n`
            }
        }
        return new GuideLinks(sections)
    }

    /**
     * The section whose heading names an export, or an empty string. A heading can name some: "par, seq, and lagged". A
     * page that only uses a thing says nothing about it, so what a text names does not count.
     */
    of(name: string): string {
        const wanted = new Set([plain(name), plain(name.replace(/3d$/, ''))])
        let best: Section | undefined
        for (const section of this.sections) {
            const names = [section.heading, ...section.heading.split(/, and |, | and /)].map(plain)
            if (names.some((heading) => wanted.has(heading)) && (!best || section.weight > best.weight)) best = section
        }
        return best ? `${best.page}#${best.id}` : ''
    }

    /** A section by its page and its heading. With a name, the section must say it. */
    section(page: string, heading: string, name?: string): string {
        const found = this.sections.find((section) => section.page === `docs/${page}.html` && section.heading === heading)
        if (!found) throw new Error(`The catalog links to the section "${heading}" of docs/guides/${page}.md, and the guide has no such section. Change the link${name ? ` of ${name} in src/stage/catalog.ts` : ' in scripts/catalog/build.ts'}.`)
        if (name && !new RegExp(`(?<![\\w.])${name}(?!\\w)`).test(found.heading + found.text)) throw new Error(`The entry ${name} links to the section "${heading}" of docs/guides/${page}.md, and the section does not name it. Change "guide" in its record in src/stage/catalog.ts.`)
        return `${found.page}#${found.id}`
    }
}
