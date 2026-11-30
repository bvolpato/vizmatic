import { FEATURED, FEATURED_ROW } from '../../src/catalog/featured'
import { CATALOG_KINDS, type Catalog, type CatalogEntry } from '../../src/catalog/types'
import { escapeHtml } from '../site-markdown'

/** The cards of the page of the catalog. They work with no script, and the script sorts and opens them. */
function card({ id, kind, summary, call, preview }: CatalogEntry, featured = false): string {
    const theme = kind === 'component' ? ' data-theme-image' : ''
    const picture = preview
        ? `<img${theme} src="${escapeHtml(preview.file)}" alt="" width="${preview.width}" height="${preview.height}" loading="lazy" decoding="async">`
        : ''
    return `<a class="cat-card"${featured ? ' data-cat-featured' : ` id="${escapeHtml(id)}"`} href="#${escapeHtml(id)}" data-kind="${kind}"><span class="cat-picture"><span class="cat-plate" aria-hidden="true"><span>${escapeHtml(call)}</span></span>${picture}</span><span class="cat-name"><code>${escapeHtml(id)}</code><small>${kind}</small></span><p>${escapeHtml(summary)}</p></a>`
}

export function renderCatalogCards(catalog: Catalog): string {
    const byId = new Map(catalog.entries.map((entry) => [entry.id, entry]))
    return [
        // A card of the row is a link to the entry. Its own card is in the list of its kind.
        ...FEATURED.slice(0, FEATURED_ROW).map((id) => card(byId.get(id)!, true)),
        ...catalog.kinds.map(({ kind, title, about }) => [
        `<div class="cat-heading" data-cat-heading="${kind}"><h2>${escapeHtml(title)}</h2><p>${escapeHtml(about)}</p></div>`,
        ...catalog.entries.filter((entry) => entry.kind === kind).map((entry) => card(entry)),
        ].join('\n')),
    ].join('\n')
}

export function renderCatalogKinds(catalog: Catalog): string {
    return ['<button type="button" data-cat-kind="" aria-pressed="true">All</button>', ...catalog.kinds.map(({ kind, entries }) => `<button type="button" data-cat-kind="${kind}" aria-pressed="false">${CATALOG_KINDS[kind].title}<small>${entries}</small></button>`)].join('')
}
