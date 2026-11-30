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

const WEIGHT: Readonly<Record<string, number>> = { objects: 3, animations: 3, 'three-d': 3, shaders: 3, layout: 3, 'text-and-math': 3, looks: 2, camera: 2, 'narrated-films': 2, concepts: 1 }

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

    /** The section that says the most about a name, or an empty string. */
    of(name: string): string {
        const call = new RegExp(`(?<![\\w.])${name}\\(`, 'g'), code = new RegExp(`\`${name}(?:\\(|\`)`, 'g'), said = new RegExp(`(?<![\\w.])${name}(?!\\w)`)
        const words = name.replace(/3d$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
        let best: Section | undefined, most = 0
        for (const section of this.sections) {
            const uses = (section.text.match(call)?.length ?? 0) + 2 * (section.text.match(code)?.length ?? 0)
            const title = said.test(section.heading) ? 24 : section.heading.toLowerCase().replace(/s\b/g, '') === words.replace(/s\b/g, '') ? 24 : 0
            const score = (Math.min(uses, 12) + (uses > 0 || title === 24 ? title : 0)) * section.weight
            if (score > most) { most = score; best = section }
        }
        return best ? `${best.page}#${best.id}` : ''
    }

    /** A section by its page and its heading, for a family. */
    section(page: string, heading: string): string {
        const found = this.sections.find((section) => section.page === `docs/${page}.html` && section.heading === heading)
        if (!found) throw new Error(`The catalog links to the section "${heading}" of docs/guides/${page}.md, and the guide has no such section. Change the link in scripts/catalog/build.ts.`)
        return `${found.page}#${found.id}`
    }
}
