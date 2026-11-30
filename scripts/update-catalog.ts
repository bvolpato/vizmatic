/**
 * Draw the pictures of the examples that changed, and write what the catalog knows of them: `pnpm catalog:update`.
 *
 *   pnpm catalog:update                    each picture that is missing, or older than its example
 *   pnpm catalog:update barChart prop3d.*  these ones, in any case
 *   pnpm catalog:update --all              all of them
 *   pnpm catalog:update --costs            measure the costs again, and draw only what changed. It takes names too
 *   pnpm catalog:update --no-cost          keep the measured costs, on a machine that is busy
 */
import { cpus, loadavg } from 'node:os'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { gpuPage } from '../src/stage/gpu-pictures'
import { buildCatalog } from './catalog/build'
import { COVERAGE_FILE, coverageOf, orphanPictures, readCoverage, type Coverage } from './catalog/check'
import { Drawer } from './catalog/draw'
import { hasPreview, previewPath, PREVIEWS_FILE, SINCE_FILE, type PreviewsFile } from './catalog/examples'

const asked = process.argv.slice(2).filter((arg) => !arg.startsWith('--')), all = process.argv.includes('--all'), costs = process.argv.includes('--costs'), cost = !process.argv.includes('--no-cost')
const build = await buildCatalog(), previews: PreviewsFile = { ...build.previews, previews: { ...build.previews.previews } }
const wanted = (id: string) => asked.some((name) => (name.endsWith('*') ? id.startsWith(name.slice(0, -1)) : id === name))
for (const name of asked) if (![...build.examples.keys()].some((id) => (name.endsWith('*') ? id.startsWith(name.slice(0, -1)) : id === name))) throw new Error(`There is no example ${name} in catalog/examples.`)

async function save(): Promise<void> {
    // An order that does not depend on the order of the work.
    const sorted = Object.fromEntries(Object.entries(previews.previews).sort(([a], [b]) => (a < b ? -1 : 1)))
    const lines = Object.entries(sorted).map(([id, record]) => `    ${JSON.stringify(id)}: ${JSON.stringify(record)}`)
    await mkdir(dirname(PREVIEWS_FILE), { recursive: true })
    await writeFile(PREVIEWS_FILE, `{\n  "note": ${JSON.stringify(previews.note)},\n  "on": ${JSON.stringify(previews.on)},\n  "previews": {\n${lines.join(',\n')}\n  }\n}\n`)
}

// A cost on a machine that is busy says so.
const load = loadavg()[0]! > cpus().length / 4 ? ', with other load' : ''
if (all && cost) previews.on = { cpu: '', gpu: '' }
const drawer = new Drawer()
let drawn = 0, done = 0
const failed: string[] = []
try {
    for (const example of build.examples.values()) {
        const known = previews.previews[example.id], old = !known || known.source !== example.hash || !hasPreview(example.id)
        if (!(asked.length > 0 ? wanted(example.id) : all || old || (costs && known.cost === 0))) continue
        try {
            const still = costs && !old ? { source: known.source, time: known.time } : await drawer.still(example, previewPath(example.id))
            const measured = cost ? await drawer.cost(example) : { cost: known?.cost ?? 0, by: known?.by ?? 'cpu' as const }
            if (measured.by === 'gpu' && !previews.on.gpu) {
                const page = await gpuPage()
                // The name of the machine, without the names of the driver.
                previews.on.gpu = page.missing === undefined ? /Apple M\d+(?: (?:Pro|Max|Ultra))?|NVIDIA [^,()/]+|AMD [^,()/]+|Intel[^,()/]*/.exec(page.device)?.[0].trim() ?? page.device : ''
                if (previews.on.gpu) previews.on.gpu += load
            }
            if (measured.by === 'cpu') previews.on.cpu ||= `${cpus()[0]!.model}, one thread${load}`
            previews.previews[example.id] = { ...still, ...measured }
            if (!costs || old) drawn++
            console.log(`${costs && !old ? 'measured' : 'drew'} ${previewPath(example.id)}${cost ? ` (${measured.cost.toFixed(2)} s for a frame, ${measured.by})` : ''}`)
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
