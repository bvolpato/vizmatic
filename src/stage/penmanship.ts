/**
 * The order and the direction in which a hand writes the lines of a letter. The shape of a letter does not say
 * them: a stem looks the same from its foot and from its head. So this file knows how a hand writes the letters,
 * the digits and the signs of Latin text, as rough ways over a grid, and it looks for the walk over the lines of
 * the letter that is most like one of them. A letter that it does not know gets the walk that costs a hand the
 * least: from the top and the left, down and to the right, around against the clock, with few lifts.
 */
import { inkOf, lengthOf, skeletonOf, type Line, type PenWay, type Skeleton } from './centerline'
import type { Path, Vec } from './geometry'

/**
 * How a hand writes a letter. Two digits are a point of a grid of 10 by 10 over the box of the letter: x from the
 * left, y from the top. A space is a lift of the pen, and `|` is between two ways to write the letter: as print,
 * with a lead from the letter before it, or as script. A capital that is not here is written as its small letter.
 */
const WAYS: Readonly<Record<string, string>> = {
    a: '9050200306294875919499|60301104072949656166798997|301104061938463046587997|022050828799 843006083987',
    b: '000904427396793907|000508397894734205|25626031072957655796|1432201002071829495755578897|803011082968765526',
    c: '827040100307295998',
    d: '8453240628598784909599|64341507294967648064677998|4524150719475046587997|84532406285987 9099',
    e: '04848260200407296997|15647150210507295998|061633302002040719497693',
    f: '91705249 0393|917062472908 1373|5492917029498886750354',
    g: '905010032555839096793908|401223425160554829080691|71402234647371 343667785929082636 7190',
    h: '00090442739599|35738060433527092756586998|155452402012091736465998|703011090544757898',
    i: '4349 4040|33385996 4040|16083996 5050|0508296996 1011|0553385997 8080',
    j: '7377592908 7171|34627267482908 8080|42483929080793 2020|6255482908365593 6060',
    k: '0009 930599|000905728346587998|0009 05728346587998|25212001031917445556471627387896|8030110906446547587998',
    l: '4049|30385998|085360401507296996|17263441201105186996',
    m: '00090231434944719399|03212209144152395481836997|000831434871848997|00191531324862788895',
    n: '000904428399|03222309055272587997|000841627996|020850677999',
    o: '603003062969969360|301104193846312012336493',
    p: '0009024081845505|0009 024081845505|2312091130516344237392',
    q: '905010032555839099|301103133240374969775434457493',
    r: '000904418091|03212209146091|092069798795',
    s: '815011145577692907|194051535658270337487793',
    t: '40476997 0393|4049 0393|50173986 0393|3036486996 0282',
    u: '00062969959099|03212218397580768997|1005296480657996|000619375044687895',
    v: '004990|0421221929699480|00051819374640537391',
    w: '0029507990|0321182956605769899590|0005192938525779889690',
    x: '0099 9009|04214256698997 917054361908|0326366694 30332519',
    y: '00042656849097792908|0046 90462908|0002236270584929273593',
    z: '00900999|00900999 2575|005051235274765849190807255495',
    A: '5009 5099 2676|095099 2676|41301306082957535256688997',
    B: '0009 00608254045496885909|0911204052453534547849085997',
    D: '0009 005093965909|33092649597752301112365797',
    E: '90000999 0474|0009 0090 0474 0999|5361503012054516284997',
    F: '0009 0090 0474|2281807679 0595',
    G: '8260200306296996 559599|8260200306296995|90500316767479|0927252110133463605748174896',
    H: '0009 9099 0494|2119 6059 241404265695',
    I: '4049|4049 0090 0999|9977645160756727044694',
    J: '9097692906|60674907 3090|741302013063776949374695',
    K: '0009 900599|314529 909274350524558698',
    L: '000999|33647381706057390817568799',
    M: '0009 00499099|0900499099|1009 10498099|00212926425862788896',
    N: '0009 009990|0009 0099 9099|09009990|01213039356062788897',
    O: '50200306296996937050|41301206183957542022357795',
    P: '0009 0060825505|3339 00608236|424447392918050211306093946625',
    Q: '50200306296996937050 5799|50200306296996937050 446898|60401306275775928060 09285988|4335150411204063646758391817467799',
    R: '0009 006082540499|0009 0060824499|201309113052544615174998',
    S: '815011145577692907|093755625053673827366896',
    T: '4049 0090|52707669390326487694',
    U: '000629699690|00062969959099|01072939474046587996',
    V: '004990|00233944516091',
    W: '0029507990|001960 405990|0620343933416955617091',
    Y: '0044 904449|0046 9009|001334636063886949383793',
    Z: '00900999|00900999 2575|0321404224639497886949283685',
    '0': '603003062969969360',
    '1': '4049|034049|024049 0999',
    '2': '02206082840999|022060827529082799',
    '3': '013070824476975908|00904486975908',
    '4': '500696 7079|200595 7079|900686 8359|3225062596 9049',
    '5': '1004438497692908 1090|901004438497692908|5244537559280648 5290',
    '6': '80401306285987754517',
    '7': '009039|009039 2575',
    '8': '815011246588591907256381|90714022454719074571',
    '9': '825011134575909599|8250111345759096792908',
    '.': '4455',
    ',': '7209',
    ':': '5050 5059',
    ';': '5050 5409',
    '!': '4046 4949',
    '?': '02206082845546 4949',
    '+': '4049 0494',
    '#': '3019 8069 0393 0696',
    '%': '30100224435230 9009 866557799886',
    '@': '634334364766636787948150200306285988',
    '$': '82712113246586782817 5059',
}

/** A walk over the lines of a skeleton: the strokes of a hand. Line `n` goes from `a` to `b` as 2n, and back as 2n + 1. */
type Walk = number[][]

/** The room between two samples of a way, as a part of the box of the letter. */
const SAMPLE = 0.11

interface Sample { x: number; y: number; dx: number; dy: number }

/** Points at an even distance along a line, with the way that the line goes at each. */
function sampled(points: readonly Vec[], step: number): Sample[] {
    const reach = [0]
    for (let i = 1; i < points.length; i++) reach.push(reach[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]))
    const length = reach[reach.length - 1]!, count = Math.max(1, Math.round(length / step)), out: Vec[] = []
    for (let k = 0, i = 0; k <= count; k++) {
        const at = length * k / count
        while (i < points.length - 2 && reach[i + 1]! < at) i++
        const a = points[i]!, b = points[Math.min(i + 1, points.length - 1)]!, room = (reach[i + 1] ?? 0) - reach[i]!, u = room > 0 ? Math.min(1, (at - reach[i]!) / room) : 0
        out.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u])
    }
    return out.map(([x, y], k) => {
        const a = out[Math.max(0, k - 1)]!, b = out[Math.min(out.length - 1, k + 1)]!, d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        return { x, y, dx: (b[0] - a[0]) / d, dy: (b[1] - a[1]) / d }
    })
}

interface Way {
    samples: Sample[]
    /** The last sample of each stroke. */
    ends: Set<number>
    starts: Vec[]
    /** The way goes straight up and down, or straight across, so its box says nothing about its width, or about its height. */
    thinX: boolean
    thinY: boolean
}

const ways = new Map<string, Way[]>()

/** The ways to write a letter, from the table. */
function waysOf(char: string): Way[] {
    let found = ways.get(char)
    if (!found) {
        // An accent takes the place of the dot of an "i".
        const dotless = char === 'ı' || char === 'ȷ', own = WAYS[dotless ? (char === 'ı' ? 'i' : 'j') : char] ?? WAYS[char.toLowerCase()]
        found = (own ? own.split('|') : []).map((text) => {
            const strokes = text.split(' ').slice(0, dotless ? 1 : undefined).map((stroke) => Array.from({ length: stroke.length / 2 }, (_, i): Vec => [Number(stroke[2 * i]), Number(stroke[2 * i + 1])]))
            const { scale, thinX, thinY } = fit(strokes.flat())
            const samples: Sample[] = [], ends = new Set<number>()
            for (const stroke of strokes) { samples.push(...sampled(stroke.map(scale), SAMPLE)); ends.add(samples.length - 1) }
            return { samples, ends, starts: strokes.map((stroke) => scale(stroke[0]!)), thinX, thinY }
        })
        ways.set(char, found)
    }
    return found
}

/** Put points in a box of 1 by 1, with the slant taken away. A box that is very thin keeps its shape, in the middle. */
function fit(points: readonly Vec[], thin?: { thinX: boolean; thinY: boolean }, slant = 0): { scale: (p: Vec) => Vec; thinX: boolean; thinY: boolean } {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
    for (const [px, y] of points) { const x = px + y * slant; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y) }
    const w = x1 - x0, h = y1 - y0, thinX = thin?.thinX ?? w < h * 0.2, thinY = thin?.thinY ?? h < w * 0.2
    const kx = 1 / Math.max(thinX ? Math.max(w, h) : w, h * 0.2, 1e-9), ky = 1 / Math.max(thinY ? Math.max(w, h) : h, w * 0.2, 1e-9)
    return { scale: ([x, y]) => [0.5 + (x + y * slant - (x0 + x1) / 2) * kx, 0.5 + (y - (y0 + y1) / 2) * ky], thinX, thinY }
}

/** Cut a line at one of its points into two lines. A ring with no end stays one line, from that point and back to it. */
function cut(skeleton: Skeleton, index: number, point: number, whole = false): Skeleton {
    const line = skeleton.lines[index]!, [x, y] = line.points[point]!, spot = skeleton.spots.length
    const spots = [...skeleton.spots, { x, y, r: skeleton.room[Math.round(y) * skeleton.width + Math.round(x)]! }]
    const piece = (points: Vec[], a: number, b: number): Line => ({ a, b, points, length: lengthOf(points), needed: true })
    const before = line.points.slice(0, point + 1), after = line.points.slice(point)
    const made = whole ? [piece([...after, ...before.slice(1)], spot, spot)] : [piece(before, line.a, spot), piece(after, spot, line.b)]
    return { ...skeleton, spots, lines: [...skeleton.lines.slice(0, index), ...made, ...skeleton.lines.slice(index + 1)] }
}

/** The lines that are a part of a ring: their two ends stay together without them. */
function ringLines({ lines, spots }: Skeleton): boolean[] {
    return lines.map((line) => {
        if (line.a === line.b) return line.points.length > 8
        const group = spots.map((_, n) => n), root = (n: number): number => (group[n] === n ? n : root(group[n]!))
        for (const other of lines) if (other !== line) group[root(other.a)] = root(other.b)
        return root(line.a) === root(line.b)
    })
}

/** The sharp corner of a line, as the index of its point, or -1. */
function cornerOf(points: readonly Vec[], reach: number): number {
    let sharp = -1, least = 0.35
    for (let i = reach; i < points.length - reach; i++) {
        const [x, y] = points[i]!, a = points[i - reach]!, b = points[i + reach]!
        const cos = ((x - a[0]) * (b[0] - x) + (y - a[1]) * (b[1] - y)) / (Math.hypot(x - a[0], y - a[1]) * Math.hypot(b[0] - x, b[1] - y) || 1)
        if (cos < least) { least = cos; sharp = i }
    }
    return sharp
}

/** A hand can start and turn inside a line: at a corner, such as at the head of an "M", and where the way starts a ring, such as at the top of an "8". */
function opened(skeleton: Skeleton, starts: readonly Vec[], scale: (p: Vec) => Vec): Skeleton {
    const far = (p: Vec, q: Vec) => Math.hypot(p[0] - q[0], p[1] - q[1])
    let out = skeleton
    skeleton.lines.forEach((line, index) => {
        if (line.a !== line.b || line.points.length <= 8 || skeleton.lines.some((other) => other !== line && (other.a === line.a || other.b === line.a))) return
        let best = 0, score = Infinity
        line.points.forEach((p, i) => { for (const start of starts) { const d = far(scale(p), start); if (d < score) { score = d; best = i } } })
        out = cut(out, index, best, true)
    })
    for (let index = 0; index < out.lines.length && out.lines.length < MOST_LINES / 2; index++) {
        const corner = cornerOf(out.lines[index]!.points, Math.round(out.spots[out.lines[index]!.a]!.r * 1.5 + 5))
        if (corner >= 0) { out = cut(out, index, corner); index-- }
    }
    const first = starts[0]!, rings = ringLines(out)
    let index = -1, point = 0, score = Infinity
    out.lines.forEach((line, n) => line.points.forEach((p, i) => { const d = far(scale(p), first); if (d < score) { score = d; index = n; point = i } }))
    if (index < 0 || !rings[index] || out.lines.length >= MOST_LINES || out.spots.some((spot) => far(scale([spot.x, spot.y]), first) < score + 0.22)) return out
    return cut(out, index, point)
}

/**
 * What a hand pays, where the box of a letter is 1 by 1: for a lift that the way does not have, for a line that it
 * writes again, for a turn at a joint, for a short line that it leaves out, for a start that is not where the way
 * starts, for a direction that is not the one of the way, for a part of the way that it does not write, for a ring
 * of an unknown letter that goes with the clock, and for each way of the table after the first.
 */
const LIFT = 0.32, RETRACE = 0.14, TURN = 0.16, SKIP = 0.06, LATE = 1.5, DIRECTION = 0.16, UNUSED = 0.35, CLOCKWISE = 0.3, LATER = 0.03
/** A line can be the part of a way that fits it best, or one that fits worse by this. */
const SPREAD = 0.25
/** The search looks at so many states, and then at so many for each part of the way, and it gives up at so many. A letter with more lines than this is written in an easy order. */
const MOST_STATES = 6000, MOST_OF_PART = 250, MOST_WAYS = 520000, MOST_LINES = 16

/**
 * The walk over all lines that is most like a way, or that costs a hand the least when there is none. It is the
 * shortest way through the states (the line that the pen is on, the lines that are done, the part of the way
 * that is done).
 */
function search(skeleton: Skeleton, way: Way | null, scale: (p: Vec) => Vec): { least: number; run: (limit: number) => { cost: number; walk: Walk } | null } {
    const { lines, spots } = skeleton, E = lines.length
    const from = (d: number) => (d & 1 ? lines[d >> 1]!.b : lines[d >> 1]!.a), to = (d: number) => from(d ^ 1)
    const pixels = lines.flatMap((line) => [line.points, [...line.points].reverse()])
    const samples = pixels.map((points) => sampled(points.map(scale), SAMPLE))
    const lengths = samples.map((list) => list.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p.x - list[i - 1]!.x, p.y - list[i - 1]!.y)), 0))
    const leaving: number[][] = spots.map(() => [])
    for (let d = 0; d < 2 * E; d++) leaving[from(d)]!.push(d)
    // A line of one cell is a dot: it has one direction.
    const real = (d: number) => lines[d >> 1]!.points.length > 1 || (d & 1) === 0
    const needed = lines.reduce((mask, line, n) => (line.needed ? mask | (1 << n) : mask), 0)
    /** The direction in which a line leaves its start, over the width of the letter there. */
    const heads = pixels.map((points, d) => {
        const reach = Math.max(6, spots[from(d)]!.r * 2), a = points[0]!
        const b = points.find((p) => Math.hypot(p[0] - a[0], p[1] - a[1]) >= reach) ?? points[points.length - 1]!, length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
        return [(b[0] - a[0]) / length, (b[1] - a[1]) / length] as const
    })
    const N = way ? way.samples.length : 1
    const gap = (p: Sample, q: Sample) => { const dx = p.x - q.x, dy = p.y - q.y; return dx * dx + dy * dy + DIRECTION * (1 - p.dx * q.dx - p.dy * q.dy) / 2 }
    // How well a line fits the part of the way from sample i to sample j, for each j.
    const fits = new Map<number, Float64Array>()
    const fitOf = (d: number, i: number): Float64Array => {
        const key = d * N + i
        let row = fits.get(key)
        if (row) return row
        const own = samples[d]!
        row = new Float64Array(N).fill(Infinity)
        if (!way) row[0] = natural(own) + (rings[d >> 1] ? Math.max(0, turnOf(own)) * CLOCKWISE : 0)
        else {
            const last = Math.min(N - 1, i + Math.ceil(own.length * 2.5) + 4)
            let before: Float64Array | null = null
            for (const p of own) {
                const now = new Float64Array(N).fill(Infinity)
                for (let j = i; j <= last; j++) {
                    const best = before ? Math.min(before[j]!, j > i ? before[j - 1]! : Infinity, j > i ? now[j - 1]! : Infinity) : j === i ? 0 : now[j - 1]!
                    now[j] = best + gap(p, way.samples[j]!)
                }
                before = now
            }
            row = before!.map((value) => value * SAMPLE)
        }
        fits.set(key, row)
        return row
    }
    const rings = way ? [] : ringLines(skeleton)
    /** The area that a line goes around, over 0 with the clock. */
    const turnOf = (own: readonly Sample[]) => own.reduce((sum, p, i) => { const q = own[(i + 1) % own.length]!; return sum + (p.x * q.y - q.x * p.y) / 2 }, 0)
    const natural = (own: readonly Sample[]): number => {
        let sum = 0
        for (const p of own) sum += (Math.max(0, -p.dy) * 0.3 + Math.max(0, -p.dx) * 0.12) * SAMPLE
        return sum
    }

    // What the lines that are left cost at the least. With it, the search does not go far along a bad way.
    const least = lines.map((line, n) => {
        const cheap = (d: number) => (way ? samples[d]!.reduce((sum, p) => sum + way.samples.reduce((low, q) => Math.min(low, gap(p, q)), Infinity), 0) * SAMPLE : fitOf(d, 0)[0]!)
        const low = Math.min(cheap(2 * n), cheap(2 * n + 1))
        return line.needed ? low : Math.min(low, SKIP + lengths[2 * n]! * 0.6)
    })
    const left = new Float64Array(1 << E).fill(-1)
    const leftOf = (mask: number): number => {
        if (left[mask]! < 0) left[mask] = least.reduce((sum, low, n) => (mask & (1 << n) ? sum : sum + low), 0)
        return left[mask]!
    }

    // The search is broad first: the state with the least cost is next. When that is too long, it goes along the way
    // part by part, and looks only at the best states of each part.
    const run = (limit: number, broad = true): { cost: number; walk: Walk } | null => {
        const looked = new Uint32Array(N + 1)
        // A heap of states by their cost.
        const keys: number[] = [], costs: number[] = [], lineOf: number[] = [], maskOf: number[] = [], placeOf: number[] = [], parents: number[] = [], lifted: boolean[] = [], heap: number[] = []
        const push = (cost: number, d: number, mask: number, i: number, parent: number, lift: boolean) => {
            const order = d < 0 ? cost : cost + leftOf(mask)
            if (order >= limit) return
            const id = costs.length
            keys.push(broad ? order : order + 1000 * (d < 0 ? N : i)); costs.push(cost); lineOf.push(d); maskOf.push(mask); placeOf.push(i); parents.push(parent); lifted.push(lift)
            let k = heap.length
            heap.push(id)
            while (k > 0) { const up = (k - 1) >> 1; if (keys[heap[up]!]! <= keys[id]!) break; heap[k] = heap[up]!; k = up }
            heap[k] = id
        }
        const pop = (): number => {
            const top = heap[0]!, end = heap.pop()!
            if (heap.length > 0) {
                let k = 0
                for (;;) {
                    let next = 2 * k + 1
                    if (next >= heap.length) break
                    if (next + 1 < heap.length && keys[heap[next + 1]!]! < keys[heap[next]!]!) next++
                    if (keys[heap[next]!]! >= keys[end]!) break
                    heap[k] = heap[next]!; k = next
                }
                heap[k] = end
            }
            return top
        }
        const cheapest = new Map<number, number>()
        const offer = (cost: number, d: number, mask: number, i: number, parent: number, lift: boolean) => {
            const key = (d * N + i) * 131072 + mask, known = cheapest.get(key)
            if (known !== undefined && known <= cost) return
            cheapest.set(key, cost)
            push(cost, d, mask, i, parent, lift)
        }
        /** Write a line next, for each part of the way that it can be. */
        const take = (base: number, d: number, mask: number, i: number, parent: number, lift: boolean) => {
            const row = fitOf(d, i), worst = Math.min(...row) + SPREAD
            for (let j = i; j < N; j++) if (row[j]! < worst) offer(base + row[j]!, d, mask | (1 << (d >> 1)), j, parent, lift)
        }
        // While the pen is in the air, it is on no line. All lifts with the same lines done are one state.
        const AIR = 2 * E
        /** A new stroke starts at a line that is not done, near the start of a stroke of the way, or at the top and the left. */
        const land = (base: number, mask: number, i: number, parent: number) => {
            const first = way && (i === 0 || way.ends.has(i - 1)) ? way.samples[i]! : null
            for (let d = 0; d < 2 * E; d++) {
                if (mask & (1 << (d >> 1)) || !real(d)) continue
                const p = samples[d]![0]!
                take(base + (first ? ((p.x - first.x) ** 2 + (p.y - first.y) ** 2) * (i === 0 ? LATE : LATE / 3) : way ? 0 : p.y * 0.25 + p.x * 0.17), d, mask, i, parent, true)
            }
        }
        const lift = (cost: number, mask: number, i: number, parent: number) => {
            if (!way) { offer(cost + LIFT, AIR, mask, 0, parent, false); return }
            // To the next stroke of the way, or where the way does not lift.
            const next = [...way.ends].find((end) => end >= i)!
            if (next + 1 < N) offer(cost + 0.02 + (next - i) * SAMPLE * UNUSED, AIR, mask, next + 1, parent, false)
            offer(cost + LIFT, AIR, mask, i, parent, false)
        }
        land(0, 0, 0, -1)
        for (let seen = 0; heap.length > 0; seen++) {
            const id = pop(), cost = costs[id]!, d = lineOf[id]!, mask = maskOf[id]!, i = placeOf[id]!
            if (d < 0) {
                const walk: Walk = [[]]
                for (let k = parents[id]!; k >= 0; k = parents[k]!) {
                    if (lineOf[k] === AIR) continue
                    walk[0]!.unshift(lineOf[k]!)
                    if (lifted[k]! && parents[k]! >= 0) walk.unshift([])
                }
                return { cost, walk }
            }
            if (cheapest.get((d * N + i) * 131072 + mask)! < cost) continue
            if (broad && seen > MOST_STATES) return run(limit, false)
            if (costs.length > MOST_WAYS) return null
            if (!broad && looked[i]!++ > (i === N - 1 ? MOST_STATES : MOST_OF_PART * (E > 13 ? 2 : 1))) continue
            if (d === AIR) { land(cost, mask, i, id); continue }
            if ((mask & needed) === needed) {
                let end = way ? (N - 1 - i) * SAMPLE * UNUSED : 0
                lines.forEach((_, n) => { if (!(mask & (1 << n))) end += SKIP + lengths[2 * n]! * 0.6 })
                push(cost + end, -1, mask, i, id, false)
            }
            const spot = to(d)
            for (const next of leaving[spot]!) {
                if (!real(next)) continue
                const again = (mask & (1 << (next >> 1))) !== 0
                // At a free end a hand turns back with ease. At a joint it does that only where a way does, such as at the waist of a "B".
                if (next === (d ^ 1) && leaving[spot]!.length > 2 && !way) continue
                const turn = (1 + heads[d ^ 1]![0] * heads[next]![0] + heads[d ^ 1]![1] * heads[next]![1]) / 2, joint = leaving[spot]!.length > 2
                // Where a line is cut, the pen goes on along it for nothing.
                take(cost + (next === (d ^ 1) && !joint ? 0.03 : joint ? turn * TURN : 0) + (again ? 0.04 + lengths[next]! * RETRACE * (way ? 1 : 2.2) : 0), next, mask, i, id, false)
            }
            lift(cost, mask, i, id)
        }
        return null
    }
    return { least: leftOf(0), run }
}

/** The order of a letter that is too complex for the search: each line by itself, from the top and the left. */
const plain = (skeleton: Skeleton): Walk => skeleton.lines.map((line, n) => ({ n, line })).sort((p, q) => {
    const start = ({ line }: { line: Line }) => Math.min(...[line.points[0]!, line.points[line.points.length - 1]!].map(([x, y]) => x + y * 0.5))
    return start(p) - start(q)
}).map(({ n, line }) => {
    const a = line.points[0]!, b = line.points[line.points.length - 1]!
    return [b[1] + b[0] * 0.4 < a[1] + a[0] * 0.4 ? 2 * n + 1 : 2 * n]
})

/** The walk over a skeleton that is most like one of the ways of a letter. */
function best(skeleton: Skeleton, list: readonly Way[], slant: number): { skeleton: Skeleton; walk: Walk } {
    let found: { cost: number; walk: Walk; skeleton: Skeleton } | null = null
    if (skeleton.lines.length < MOST_LINES) {
        const points = skeleton.lines.flatMap((line) => line.points)
        const searches = (list.length > 0 ? list : [null]).map((way, index) => {
            const { scale } = fit(points, way ?? { thinX: true, thinY: true }, slant), open = opened(skeleton, way?.starts ?? [[0.6, 0]], scale)
            const { least, run } = search(open, way, scale), later = index * LATER
            return { open, least: least + later, run, later }
        })
        // The way that looks best is first. It gives a limit for the others.
        for (const { open, run, later } of searches.sort((a, b) => a.least - b.least)) {
            const made = run(found ? found.cost - later : Infinity)
            if (made) found = { cost: made.cost + later, walk: made.walk, skeleton: open }
        }
    }
    return found ?? { skeleton, walk: plain(skeleton) }
}

/** How far the stems of a font lean to the right, as a part of their height. The ways are upright. */
export function slantOf(stems: readonly Path[], size: number): number {
    const found: [lean: number, weight: number][] = []
    for (const path of stems) for (const { points } of skeletonOf(path, size)?.lines ?? []) for (let i = 8; i < points.length; i += 4) {
        const dx = points[i]![0] - points[i - 8]![0], dy = points[i]![1] - points[i - 8]![1]
        if (Math.abs(dy) > Math.abs(dx) * 1.2) found.push([-dx / dy, Math.abs(dy)])
    }
    found.sort((a, b) => a[0] - b[0])
    let half = found.reduce((sum, [, weight]) => sum + weight, 0) / 2
    for (const [lean, weight] of found) { half -= weight; if (half <= 0) return lean }
    return 0
}

/** The parts of a skeleton that do not touch each other, from the longest. */
function partsOf(skeleton: Skeleton): Skeleton[] {
    const group = skeleton.spots.map((_, n) => n), root = (n: number): number => (group[n] === n ? n : root(group[n]!))
    for (const line of skeleton.lines) group[root(line.a)] = root(line.b)
    const parts = new Map<number, Line[]>()
    for (const line of skeleton.lines) parts.set(root(line.a), [...(parts.get(root(line.a)) ?? []), line])
    const total = (lines: readonly Line[]) => lines.reduce((sum, line) => sum + line.length, 0)
    return [...parts.values()].sort((a, b) => total(b) - total(a)).map((lines) => ({ ...skeleton, lines }))
}

/**
 * The way of a pen that writes a filled path. `size` is the size of the font that the path is from, `char` is the
 * letter that it is, and `slant` is the `slantOf` its font.
 */
export function penWay(path: Path, size: number, char = '', slant = 0): PenWay {
    const skeleton = skeletonOf(path, size)
    if (!skeleton) return { strokes: [], flares: [] }
    // A letter with an accent is the letter first, and then the parts of the accent from the left.
    const [base, ...marks] = char.normalize('NFD'), parts = marks.length > 0 ? partsOf(skeleton) : []
    if (parts.length < 2) return inkOf([best(skeleton, waysOf(base ?? ''), slant)])
    const left = ({ lines }: Skeleton) => Math.min(...lines.flatMap((line) => line.points.map((p) => p[0])))
    const body = base === 'i' ? 'ı' : base === 'j' ? 'ȷ' : base!
    return inkOf([best(parts[0]!, waysOf(body), slant), ...parts.slice(1).sort((a, b) => left(a) - left(b)).map((part) => best(part, [], slant))])
}
