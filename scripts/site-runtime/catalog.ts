/** The page of the catalog: search with the ranking of the CLI, filters, and the details of an entry by its link. */
import { CatalogSearch, strongHits } from '../../src/catalog/search'
import type { Catalog, CatalogEntry, CatalogParam } from '../../src/catalog/types'

/** The entry that the link names. A link with a broken escape names none. */
const hashId = (): string => {
    try {
        return decodeURIComponent(location.hash.slice(1))
    } catch {
        return ''
    }
}
const find = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document): T => {
    const found = root.querySelector<T>(selector)
    if (!found) throw new Error(`The page of the catalog has no ${selector}`)
    return found
}
const page = find('[data-cat]'), grid = find('[data-cat-grid]', page), input = find<HTMLInputElement>('#catSearch', page), count = find('#catCount', page), empty = find('[data-cat-empty]', page), tagRow = find('[data-cat-tags]', page)
const dialog = find<HTMLDialogElement>('[data-cat-dialog]', page), body = find('[data-cat-body]', dialog), heading = find('#catTitle', dialog), meta = find('[data-cat-meta]', dialog)
const kindButtons = [...page.querySelectorAll<HTMLButtonElement>('[data-cat-kind]')], headings = [...grid.querySelectorAll<HTMLElement>('[data-cat-heading]')], cards = [...grid.querySelectorAll<HTMLAnchorElement>('.cat-card[id]')], featured = [...grid.querySelectorAll<HTMLAnchorElement>('[data-cat-featured]')]
const cardOf = new Map(cards.map((card) => [card.id, card])), inOrder = [...grid.children]

let search: CatalogSearch<CatalogEntry> | undefined
let kind = '', tag = '', listed: string[] = cards.map(({ id }) => id)

const ready = fetch('catalog.json').then((response) => {
    if (!response.ok) throw new Error(`catalog.json: ${response.status}`)
    return response.json() as Promise<Catalog>
}).then((data) => {
    search = new CatalogSearch(data.entries)
    return data
})

/** What a filter or a search leaves. With words, the best one is first. */
function update(): void {
    const query = input.value.trim()
    const found = search?.search(query, { ...(kind ? { kind } : {}), ...(tag ? { tag } : {}) })
    // A person looks at more pictures than an agent reads lines.
    const hits = found && (query ? strongHits(found, 0.2) : found).map(({ entry }) => entry)
    const shown = new Set(hits ? hits.map(({ id }) => id) : cards.filter((card) => !kind || card.dataset['kind'] === kind).map(({ id }) => id))
    for (const card of cards) card.hidden = !shown.has(card.id)
    // The row of the first pictures is for a person who looks around.
    for (const card of featured) card.hidden = query !== '' || kind !== '' || tag !== ''
    for (const line of headings) line.hidden = query !== '' || (kind !== '' && line.dataset['catHeading'] !== kind) || !cards.some((card) => card.dataset['kind'] === line.dataset['catHeading'] && shown.has(card.id))
    if (query && hits) grid.append(...hits.map(({ id }) => cardOf.get(id)!))
    else grid.append(...inOrder)
    listed = query && hits ? hits.map(({ id }) => id) : cards.filter(({ hidden }) => !hidden).map(({ id }) => id)
    count.textContent = `${shown.size} ${shown.size === 1 ? 'entry' : 'entries'}`
    empty.hidden = shown.size > 0
    for (const button of kindButtons) button.setAttribute('aria-pressed', String(button.dataset['catKind'] === kind))
    showTags(hits ?? [], query)
    keepState(query)
}

/** Tags that say the kind again. */
const PLAIN_TAGS = new Set(['figure', 'tsx', 'sound effect', '3d prop', 'shader', 'mood', 'score'])

/** The tags that cut the list into parts. */
function showTags(hits: readonly CatalogEntry[], query: string): void {
    const counts = new Map<string, number>()
    for (const { tags } of hits) for (const name of tags) if (!PLAIN_TAGS.has(name)) counts.set(name, (counts.get(name) ?? 0) + 1)
    const some = [...counts].filter(([, amount]) => amount > 1 && amount < hits.length).sort(([a, x], [b, y]) => y - x || (a < b ? -1 : 1)).slice(0, 10).map(([name]) => name)
    const names = tag ? [tag, ...some.filter((name) => name !== tag)] : kind || query ? some : []
    tagRow.hidden = names.length === 0
    tagRow.replaceChildren(...names.map((name) => {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = name
        button.setAttribute('aria-pressed', String(name === tag))
        button.addEventListener('click', () => { tag = tag === name ? '' : name; update() })
        return button
    }))
}

/** The filter is in the address, so a link to a list can be shared. The entry is in its fragment. */
function keepState(query: string): void {
    const address = new URL(location.href)
    for (const [name, value] of [['q', query], ['kind', kind], ['tag', tag]] as const) { if (value) address.searchParams.set(name, value); else address.searchParams.delete(name) }
    if (address.href !== location.href) history.replaceState(history.state, '', address)
}

// ── The details of an entry ─────────────────────────────────────────────────

const make = (name: string, attributes: Record<string, string> = {}, ...children: (Node | string)[]): HTMLElement => {
    const node = document.createElement(name)
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value)
    node.append(...children)
    return node
}

const KEYWORDS = new Set('import from export default const let for of in if else return async await function new as type true false null undefined'.split(' '))

/** Colors for a short example: comments, texts, numbers, words of the language, and calls. */
function colored(source: string): DocumentFragment {
    const out = document.createDocumentFragment(), pattern = /(\/\/[^\n]*)|('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`)|\b(\d[\d_.]*)\b|([A-Za-z_$][\w$]*)(?=(\s*\()?)/g
    let last = 0
    for (const match of source.matchAll(pattern)) {
        const [all, comment, quoted, number, word, calls] = match
        const name = comment ? 'c' : quoted ? 's' : number ? 'n' : word && KEYWORDS.has(word) ? 'k' : calls ? 'f' : ''
        out.append(source.slice(last, match.index))
        out.append(name ? make('span', { class: name }, all) : all)
        last = match.index + all.length
    }
    out.append(source.slice(last))
    return out
}

function codeBlock(source: string, line = false): HTMLElement {
    const copy = make('button', { type: 'button', 'aria-label': 'Copy the code' }, 'Copy')
    copy.addEventListener('click', () => {
        void navigator.clipboard.writeText(source).then(() => { copy.textContent = 'Copied' }, () => { copy.textContent = 'Press ⌘C' })
        setTimeout(() => { copy.textContent = 'Copy' }, 1600)
    })
    const code = make('code')
    code.append(colored(source.trimEnd()))
    return make('div', { class: `cat-code${line ? ' is-line' : ''}` }, make('pre', { tabindex: '0' }, code), copy)
}

function paramRows(params: readonly CatalogParam[]): HTMLElement[] {
    return params.map(({ name, type, argument, required, default: initial, range, about }) => {
        const facts = [initial === undefined ? '' : `Default: ${initial}.`, range ? `${range}.` : ''].filter(Boolean).join(' ')
        return make('tr', {}, make('th', { scope: 'row' }, make('code', required && !argument ? { class: 'is-required' } : {}, name)), make('td', {}, make('code', {}, type)), make('td', {}, [about ?? '', facts].filter(Boolean).join(' ')))
    })
}

function section(title: string, ...children: (Node | string)[]): HTMLElement { return make('section', { class: 'cat-wide' }, make('h3', {}, title), ...children) }

function link(id: string): HTMLElement { return make('a', { href: `#${id}` }, id) }

function joined(nodes: readonly (Node | string)[]): (Node | string)[] { return nodes.flatMap((node, index) => (index ? [', ', node] : [node])) }

function fill(entry: CatalogEntry, data: Catalog): void {
    const { id, summary, call, params, sets, notes, needs, cost, since, related, guide, covers, example, preview, tags } = entry
    heading.textContent = entry.title
    meta.textContent = `${entry.kind} · since ${since}`
    const facts = make('dl', { class: 'cat-facts' }), fact = (name: string, ...value: (Node | string)[]) => facts.append(make('dt', {}, name), make('dd', {}, ...value))
    fact('id', make('code', {}, id))
    if (needs.length) fact('needs', needs.join(', '))
    if (cost && cost.seconds > 0) fact('cost', `${cost.seconds} s for one frame of 1920 by 1080, ${cost.by === 'gpu' ? 'GPU' : 'CPU'}, ${cost.on}`)
    if (covers.length) fact('also', covers.join(', '))
    if (related.length) fact('related', ...joined(related.map(link)))
    if (guide) fact('guide', make('a', { href: guide }, guide.replace(/^docs\//, '').replace(/\.html/, '').replace('#', ': ').replace(/-/g, ' ')))
    fact('tags', tags.join(', '))
    fact('command', make('code', {}, example ? `vizmatic catalog example ${id}` : `vizmatic catalog show ${id}`))
    const text = make('div', {}, make('p', { class: 'cat-lead' }, summary), facts)
    const use = make('div', {}, ...(entry.import ? [codeBlock(entry.import, true)] : []), codeBlock(call, true))
    const left = make('div', {})
    if (preview) {
        const picture = make('img', { src: preview.file, alt: `A still of the example of ${entry.title}`, width: String(preview.width), height: String(preview.height) })
        const shot = make('div', { class: 'cat-shot' }, picture)
        picture.addEventListener('error', () => shot.remove())
        left.append(shot)
    }
    body.replaceChildren(...(preview ? [left, text] : [text]), make('section', preview ? { class: 'cat-wide' } : {}, make('h3', {}, 'Use'), use))
    if (example) body.append(section(entry.kind === 'component' ? 'Example, a whole frame' : 'Example, a whole file', codeBlock(example)))
    const shared = sets.filter((set) => data.paramSets[set])
    if (params.length || shared.length) {
        const rows = [...paramRows([...params.filter(({ argument }) => argument), ...params.filter(({ argument }) => !argument)]), ...shared.flatMap((set) => paramRows(data.paramSets[set]!))]
        const table = make('table', { class: 'cat-params' }, make('thead', {}, make('tr', {}, make('th', { scope: 'col' }, 'Name'), make('th', { scope: 'col' }, 'Type'), make('th', { scope: 'col' }, 'What it is'))), make('tbody', {}, ...rows))
        body.append(section(entry.kind === 'component' ? 'Props' : 'Parameters', make('div', { class: 'cat-scroll' }, table)))
    }
    if (notes.length) body.append(section('Notes', make('ul', { class: 'cat-notes' }, ...notes.map((note) => make('li', {}, note)))))
}

/** The entry of the fragment of the address is open. */
async function followAddress(): Promise<void> {
    const id = hashId()
    if (!cardOf.has(id)) {
        if (dialog.open) dialog.close()
        return
    }
    const data = await ready, entry = data.entries.find((one) => one.id === id)
    if (!entry || hashId() !== id) return
    fill(entry, data)
    if (!dialog.open) dialog.showModal()
    body.scrollTop = 0
    body.focus({ preventScroll: true })
}

function step(by: number): void {
    const at = listed.indexOf(hashId()), next = listed[(at + by + listed.length) % listed.length]
    if (next !== undefined) location.replace(`#${next}`)
}

dialog.addEventListener('close', () => {
    const card = cardOf.get(hashId())
    // Back to the list, with no entry in the address and the focus where it was.
    history.replaceState(history.state, '', `${location.pathname}${location.search}`)
    card?.focus({ preventScroll: true })
    card?.scrollIntoView({ block: 'nearest' })
})
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
dialog.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' || (event.target as Element).closest('pre, .cat-scroll')) return
    event.preventDefault()
    step(event.key === 'ArrowLeft' ? -1 : 1)
})
find('[data-cat-close]', dialog).addEventListener('click', () => dialog.close())
for (const button of dialog.querySelectorAll<HTMLButtonElement>('[data-cat-step]')) button.addEventListener('click', () => step(Number(button.dataset['catStep'])))

// ── The list ────────────────────────────────────────────────────────────────

for (const button of kindButtons) button.addEventListener('click', () => {
    kind = button.dataset['catKind'] ?? ''
    tag = ''
    update()
})
input.addEventListener('input', update)
input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && input.value) { input.value = ''; update() }
    if (event.key !== 'ArrowDown' && event.key !== 'Enter') return
    event.preventDefault()
    const first = listed[0] === undefined ? undefined : cardOf.get(listed[0])
    if (event.key === 'Enter') first?.click()
    else first?.focus()
})
// The arrows go from card to card, as in a list of pictures.
grid.addEventListener('keydown', (event) => {
    const card = (event.target as Element).closest<HTMLAnchorElement>('.cat-card')
    if (!card || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    const shown = listed.map((id) => cardOf.get(id)!), at = shown.indexOf(card), here = card.getBoundingClientRect()
    let next: HTMLAnchorElement | undefined
    if (event.key === 'ArrowLeft') next = shown[at - 1]
    else if (event.key === 'ArrowRight') next = shown[at + 1]
    else {
        const down = event.key === 'ArrowDown', rest = down ? shown.slice(at + 1) : shown.slice(0, at).reverse()
        next = rest.find((other) => { const box = other.getBoundingClientRect(); return Math.abs(box.left - here.left) < 8 && (down ? box.top > here.top + 8 : box.top < here.top - 8) })
        if (!next && !down) { event.preventDefault(); input.focus(); return }
    }
    if (next) { event.preventDefault(); next.focus() }
})
document.addEventListener('keydown', (event) => {
    if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || document.querySelector('dialog[open]') || (event.target as Element).closest('input, textarea, select, [contenteditable]')) return
    event.preventDefault()
    input.focus()
    input.select()
})
// A picture that does not load leaves the use of the entry in its place.
grid.addEventListener('error', (event) => { if (event.target instanceof HTMLImageElement) event.target.remove() }, true)
addEventListener('hashchange', () => { void followAddress() })

const asked = new URLSearchParams(location.search)
input.value = asked.get('q') ?? ''
kind = kindButtons.some((button) => button.dataset['catKind'] === asked.get('kind')) ? asked.get('kind') ?? '' : ''
tag = asked.get('tag') ?? ''
void ready.then(() => { update(); return followAddress() }, () => { count.textContent = `${cards.length} entries. The search did not load` })
