/**
 * Draw the pictures of the examples that changed, and write what the catalog knows of them: `pnpm catalog:update`.
 *
 *   pnpm catalog:update                    each picture that is missing, or older than its example
 *   pnpm catalog:update barChart prop3d.*  these ones, in any case
 *   pnpm catalog:update --all              all of them
 *   pnpm catalog:update --costs --all      measure the costs again, and draw only what changed. It takes names too
 *   pnpm catalog:update --no-cost          keep the measured costs, on a machine that is busy
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { buildCatalog } from './catalog/build'
import { COVERAGE_FILE, coverageOf, orphanPictures, readCoverage, type Coverage } from './catalog/check'
import { Drawer } from './catalog/draw'
import { pictureHash, previewPath, PREVIEWS_FILE, SINCE_FILE, type PreviewsFile } from './catalog/examples'

const asked = process.argv.slice(2).filter((arg) => !arg.startsWith('--')), all = process.argv.includes('--all'), costs = process.argv.includes('--costs'), cost = !process.argv.includes('--no-cost')
const build = await buildCatalog(), previews: PreviewsFile = { ...build.previews, previews: { ...build.previews.previews } }
const wanted = (id: string) => asked.some((name) => (name.endsWith('*') ? id.startsWith(name.slice(0, -1)) : id === name))
for (const name of asked) if (![...build.examples.keys()].some((id) => (name.endsWith('*') ? id.startsWith(name.slice(0, -1)) : id === name))) throw new Error(`There is no example ${name} in catalog/examples.`)

async function save(): Promise<void> {
    // An order that does not depend on the order of the work.
    const sorted = Object.fromEntries(Object.entries(previews.previews).sort(([a], [b]) => (a < b ? -1 : 1)))
    const lines = Object.entries(sorted).map(([id, record]) => `    ${JSON.stringify(id)}: ${JSON.stringify(record)}`)
    await mkdir(dirname(PREVIEWS_FILE), { recursive: true })
    await writeFile(PREVIEWS_FILE, `{\n  "note": ${JSON.stringify(previews.note)},\n  "previews": {\n${lines.join(',\n')}\n  }\n}\n`)
}

const drawer = new Drawer()
let drawn = 0, done = 0
const failed: string[] = []
try {
    for (const example of build.examples.values()) {
        const { id } = example, known = previews.previews[id], old = !known || known.source !== example.hash || known.picture !== pictureHash(id)
        if (!(asked.length > 0 ? wanted(id) : all || old)) continue
        try {
            const still = costs && !old ? { source: known.source, time: known.time } : await drawer.still(example, previewPath(id))
            let price = cost ? await drawer.cost(example) : known?.cost ?? null
            // Other programs only add to a time, so the least one that was measured of one example is the best one.
            if (price && !old && known.cost?.by === price.by && known.cost.seconds < price.seconds) price = known.cost
            previews.previews[id] = { ...still, picture: pictureHash(id), cost: price }
            if (!costs || old) drawn++
            console.log(`${costs && !old ? 'measured' : 'drew'} ${previewPath(id)}${price && cost ? ` (${price.seconds} s for a frame, ${price.by})` : ''}`)
            if (++done % 20 === 0) await save()
        } catch (error) {
            failed.push(`${example.path} does not draw: ${(error as Error).message}`)
        }
    }
} finally {
    await drawer.close()
}
for (const id of Object.keys(previews.previews)) if (!build.examples.has(id)) delete previews.previews[id]
for (const path of await orphanPictures(new Set(build.examples.keys()))) console.log(`${path} is a picture of no example. Remove it`)
await save()

// A new entry came with the version that the package has now.
if (build.undated.length > 0) {
    const since = JSON.parse(await readFile(SINCE_FILE, 'utf8').catch(() => '{}')) as Record<string, string[]>
    since[build.catalog.version] = [...since[build.catalog.version] ?? [], ...build.undated].sort()
    await writeFile(SINCE_FILE, `${JSON.stringify(since, null, 2)}\n`)
    console.log(`${build.undated.length} entries are new in ${build.catalog.version}`)
}

const after = await buildCatalog(), now = coverageOf(after.catalog), old = await readCoverage()
const floor: Coverage = Object.fromEntries([...new Set([...Object.keys(old), ...Object.keys(now)])].sort().map((kind) => {
    const a = old[kind as keyof Coverage] ?? { examples: 0, previews: 0 }, b = now[kind as keyof Coverage] ?? { examples: 0, previews: 0 }
    return [kind, { examples: Math.max(a.examples, b.examples), previews: Math.max(a.previews, b.previews) }]
}))
await writeFile(COVERAGE_FILE, `${JSON.stringify(floor, null, 2)}\n`)
for (const line of failed) console.error(line)
if (failed.length > 0) process.exitCode = 1
console.log(`${drawn} pictures drawn. Look at each one. Then run pnpm build and pnpm catalog:check`)
