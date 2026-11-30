/** Check the catalog: `pnpm catalog:check`. With --site, the file of the website too. Nothing is drawn. */
import { checkCatalog, coverageTable, NO_EXAMPLE } from './catalog/check'

const site = process.argv.includes('--site')
const { build, problems } = await checkCatalog({ 'dist/catalog.json': 'pnpm build', ...(site ? { 'docs/catalog.json': 'pnpm site:build' } : {}) })
console.log(coverageTable(build.catalog))
for (const [id, why] of Object.entries(NO_EXAMPLE)) console.log(`  ${id} has no example: ${why}.`)
if (problems.length > 0) {
    console.error(`\nThe catalog has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n${problems.map((line) => `- ${line}`).join('\n')}`)
    process.exit(1)
}
console.log(`catalog ok: ${build.catalog.count} entries, ${build.examples.size} examples run, and their pictures are current`)
