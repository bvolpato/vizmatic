/** The GLSL of a lake between woods and hills, as three pictures: the sky, the hills with a town on the far shore, and the wood at the near one. */
const COMMON = `
float n1(vec3 p) { return tile(p).x; }
/** The color of the haze in a direction. */
vec3 hazeOf(vec3 d) { float c = max(dot(d, toSun), 0.0); return low * 0.92 + sun * (0.10 * pow(c, 4.0) + 0.30 * pow(c, 24.0)); }
/** How much of a way through the haze is lost: it lies in the valley and thins upward. */
float lost(float z0, float z1, float t, float thick, float high) { float a = z0 / high, b = z1 / high, k = abs(b - a) < 1e-3 ? exp(-a) : (exp(-a) - exp(-b)) / (b - a); return 1.0 - exp(-thick * t * max(k, 0.0)); }
`

export const SKY = `${COMMON}vec4 light(Ray ray) {
    vec3 d = ray.direction; float up = max(d.z, 0.0), c = max(dot(d, toSun), 0.0);
    vec3 l = mix(low, sky, pow(up, 0.55) / (pow(up, 0.55) + 0.22));
    l += sun * (0.10 * pow(c, 5.0) + 0.22 * pow(c, 40.0));
    // Clouds in two heights, thin, long and lit from the sun.
    vec3 lit = low * 0.75 + sun * (0.22 + 0.85 * pow(c, 6.0)), shade = sky * 0.75 + low * 0.28;
    for (int k = 0; k < 2; k++) {
        float fk = float(k), high = k == 0 ? 0.055 : 0.03; vec2 u = d.xy / (up + high) * vec2(0.16, 0.30) * (k == 0 ? 1.0 : 1.7) + fk * 3.7 + seed * 1.37;
        float a = tileFbm(vec3(u, 1.0 + fk), 9), b = tileFbm(vec3(u + toSun.xy * vec2(0.05, 0.09), 1.0 + fk), 9), m = smoothstep(0.06, 0.40, a + 0.12 * fk - 0.06) * smoothstep(0.015, 0.16, up) * (k == 0 ? 0.85 : 0.6) * cloudy;
        float thick = clamp(0.5 + 2.4 * (b - a), 0.0, 1.0);
        l = mix(l, mix(lit, shade, 0.25 + 0.65 * thick * smoothstep(0.1, 0.5, a)), m);
    }
    if (lamps > 0.5 && sky.b < 0.12) l += stars(d, 0.55) * 0.16 * smoothstep(0.04, 0.3, up);
    return vec4(l, 1.0);
}`

export const HILLS = `${COMMON}float base(vec2 p) {
    p.x += seed * 611.0;
    float a = 0.5 + 1.15 * n1(vec3(p * 0.00105, 1.5)), b = 0.5 + 1.2 * n1(vec3(p * 0.00042, 7.5)), s = n1(vec3(p * 0.006, 3.5));
    float r1 = abs(n1(vec3(p * 0.0016 + 3.0, 5.5))), r2 = n1(vec3(p * 0.0026, 9.5));
    float h = smoothstep(440.0, 1050.0, p.y + 160.0 * s + 90.0 * r2) * (20.0 + 110.0 * max(a, 0.0) + 46.0 * r2 - 60.0 * r1) + smoothstep(1300.0, 3200.0, p.y) * (90.0 + 520.0 * max(b, 0.0) - 200.0 * r1 + 60.0 * r2);
    return max(h, 0.0) + 6.0 * s * smoothstep(450.0, 700.0, p.y);
}
/** The wood on the hills: a crown for each cell, pointed ones and round ones, with clearings. */
float crowns(vec2 p, float px, out float tone, out float open_) {
    p.x += seed * 611.0; float cell = 7.5; vec2 g = p / cell, id = floor(g); float best = 0.0; tone = 0.5;
    float glade = smoothstep(0.16, 0.30, n1(vec3(p * 0.0045, 11.5))); open_ = glade;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
        vec2 c = id + vec2(i, j), r = hash2(c + 0.5); vec3 q = hash3(vec3(c, 4.0));
        if (q.z < 0.04 + glade) continue;
        float far_ = length(g - c - 0.15 - 0.7 * r) * cell, round_ = step(0.72, hash(c + 9.5 + floor(0.5 + 3.0 * n1(vec3(p * 0.003, 2.0))))), high = mix(9.0, 19.0, q.x * q.x) * (1.0 - 0.3 * round_), wide = mix(3.0, 5.2, q.y) * (1.0 + 0.25 * round_);
        float u = far_ / wide; if (u > 1.0) continue;
        float h = high * (round_ > 0.5 ? 0.35 + 0.65 * sqrt(1.0 - u * u) + 0.22 * n1(vec3(p * 0.30, 2.5)) + 0.10 * n1(vec3(p * 1.1, 4.5)) : 1.0 - pow(u, 0.9) * 0.85);
        if (h > best) { best = h; tone = fract(q.x * 7.0 + q.y) * 0.6 + 0.4 * round_; }
    }
    return best;
}
float sunOver(vec3 p) { float o = 1.0, t = 25.0; for (int i = 0; i < 14; i++) { vec3 q = p + toSun * t; o = min(o, 0.5 + 0.5 * (q.z - base(q.xy) - 8.0) / (0.05 * t + 4.0)); t *= 1.38; } return smoothstep(0.0, 1.0, o); }
/** Houses at the foot of the hills, in the plane of the far shore: rgb, and how much. */
vec4 town(vec3 p, float px) {
    vec4 s = vec4(0.0); if (townOn < 0.01) return s;
    for (int row = 2; row >= 0; row--) {
        float fr = float(row), w = 11.5 + 2.0 * fr, x = p.x + fr * 5.3, n = floor(x / w), dens = smoothstep(-0.12, 0.22, n1(vec3(n * w * 0.008, 5.5, fr))) * smoothstep(340.0, 220.0, abs(x - townAt)); vec3 r = hash3(vec3(n, fr, 2.0));
        // The gardens of a row hide the feet of the one behind it.
        float yard = 0.8 + fr * 5.5 + 2.0 * n1(vec3(x * 0.02, 1.0, fr)) + 3.4 * max(n1(vec3(x * 0.10, 4.0, fr)), -0.2) + 1.3 * n1(vec3(x * 0.8, p.z * 0.8, fr));
        if (p.z < yard && abs(x - townAt) < 330.0) s = vec4(mix(vec3(0.016, 0.030, 0.015), vec3(0.062, 0.076, 0.028), clamp(0.45 + 1.7 * n1(vec3(x * 0.45, p.z * 0.45, fr + 7.0)), 0.0, 1.0)) * (sky * 0.75 + low * 0.35 + sun * 0.4 * max(0.35 - toSun.y, 0.0)), 1.0);
        if (r.z > 0.35 + 0.6 * dens || dens < 0.05) continue;
        float f = (fract(x / w) - 0.5) * w, half_ = mix(3.6, 5.0, r.x), wall = mix(2.9, 4.9, r.y), z = p.z - 1.0 - fr * 5.5 - 2.0 * n1(vec3(n * 0.3, 1.0, fr)), gable = r.x > 0.5 ? wall + 0.9 * (half_ + 0.5 - abs(f)) : wall + 2.6 * smoothstep(half_ + 0.6, half_ - 1.8, abs(f));
        if (abs(f) > half_ + 0.4 || z > gable || z < 0.3 + 0.9 * n1(vec3(x * 0.7, 2.5, fr))) continue;
        bool roof = z > wall; if (!roof && abs(f) > half_) continue;
        vec3 c = roof ? vec3(0.055, 0.040, 0.036) * (0.8 + 0.5 * r.z) : r.z < 0.3 ? vec3(0.21, 0.052, 0.038) : r.z < 0.55 ? vec3(0.30, 0.20, 0.085) : r.z < 0.75 ? vec3(0.36, 0.34, 0.30) : vec3(0.115, 0.085, 0.062);
        c *= sky * 0.9 + low * 0.45 + sun * 0.35 * max(-toSun.y + 0.3, 0.0);
        if (!roof) {
            vec2 g = vec2(f + half_, z - 0.9) / vec2(1.7, 2.3), id = floor(g), q = abs(fract(g) - 0.5); float on = step(0.52, hash(vec3(id, n * 3.0 + fr))) * step(id.y, 1.5) * step(0.0, z - 0.9);
            float pane = smoothstep(0.02, -0.02, max(q.x - 0.27, q.y - 0.30));
            c = mix(c, mix(vec3(0.01), heat(mix(2100.0, 3300.0, hash(id + n))) * mix(0.9, 3.2, hash(id.yx + n * 2.0)) * lamps, on), pane * mix(0.5, 1.0, on * lamps));
        }
        s = vec4(c, 1.0);
    }
    return s;
}
vec4 light(Ray ray) {
    vec3 o = ray.origin, d = ray.direction, c = vec3(0.0); float t = 440.0, px = footprint(1.0), tone = 0.5, open_ = 0.0; bool hit = false; vec3 p = o;
    for (int i = 0; i < 300 && t < 5200.0; i++) {
        p = o + d * t; float h = base(p.xy), room = p.z - h - 19.5;
        if (room > 0.0) { if (p.z > 520.0) break; t += max(room * 0.8, 0.0035 * t); continue; }
        float k = crowns(p.xy, px * t, tone, open_), e = p.z - h - k;
        if (e < 0.0) { hit = true; break; }
        t += clamp(e * 0.28, max(0.0007 * t, 0.25), 4.0);
    }
    vec3 hz = hazeOf(d); float a = 0.0;
    if (hit) {
        a = 1.0; float h = base(p.xy), e = 1.2 + 0.0007 * t, tn, oo, k0 = crowns(p.xy, px, tone, open_); float ignored;
        vec2 gb = vec2(base(p.xy + vec2(14.0, 0.0)) - base(p.xy - vec2(14.0, 0.0)), base(p.xy + vec2(0.0, 14.0)) - base(p.xy - vec2(0.0, 14.0))) / 28.0;
        vec2 gc = vec2(crowns(p.xy + vec2(e, 0.0), px, tn, oo) - crowns(p.xy - vec2(e, 0.0), px, tn, oo), crowns(p.xy + vec2(0.0, e), px, tn, oo) - crowns(p.xy - vec2(0.0, e), px, tn, oo)) / (2.0 * e);
        vec3 n = normalize(vec3(-gb - 0.42 * clamp(gc, -2.0, 2.0), 1.0)); float deep = clamp((p.z - h) / 13.0, 0.0, 1.0), ao = 0.25 + 0.75 * deep;
        vec4 twig = tile(p * 0.85, 0.0006 * t); n = normalize(n + 0.55 * vec3(twig.yw, 0.0) * smoothstep(2600.0, 500.0, t)); ao *= 0.80 + 0.55 * twig.x * smoothstep(2600.0, 500.0, t);
        vec3 leaf = mix(mix(vec3(0.020, 0.036, 0.020), vec3(0.048, 0.062, 0.026), tone), vec3(0.105, 0.082, 0.026), smoothstep(0.75, 1.0, tone) * 0.8), grass = vec3(0.12, 0.12, 0.045);
        leaf = mix(leaf, vec3(0.16, 0.085, 0.020) * (0.6 + 0.8 * fract(tone * 9.0)), autumn * 0.75 * smoothstep(0.38, 0.62, tone)); leaf *= 0.72 + 0.9 * clamp(0.5 + n1(vec3(p * 0.45)), 0.0, 1.0) * smoothstep(2400.0, 600.0, t) + 0.28 * smoothstep(600.0, 2400.0, t); leaf = mix(leaf, grass, open_ * step(k0, 0.5)); float shade_ = sunOver(p + vec3(0.0, 0.0, 6.0));
        c = leaf * ((sky * (0.45 + 0.55 * n.z) + low * 0.30) * ao * 1.15 + sun * shade_ * max(dot(n, toSun) + 0.12, 0.0) * (0.35 + 0.65 * deep) * 1.25);
        // Crowns before the sun shine at their edges.
        c += leaf * vec3(1.5, 1.2, 0.5) * sun * shade_ * pow(max(dot(d, toSun), 0.0), 5.0) * deep * deep * 1.3;
        float m = lost(o.z, p.z, t, thick, 60.0), wisp = 1.0 + 1.3 * n1(vec3(p.x * 0.004, p.z * 0.02, 3.5 + p.y * 0.001));
        m = 1.0 - (1.0 - m) * exp(-mist * 0.9 * max(wisp, 0.1) * exp(-max(p.z, 0.0) / 14.0)); m = max(m, 1.0 - exp(-0.00030 * t * (0.35 + fog)));
        c = mix(c, mix(hz, mix(low, sky, 0.5), 0.35 * smoothstep(800.0, 4000.0, t)), clamp(m, 0.0, 1.0));
    }
    // Lights of single houses on the slope.
    if (hit && townOn > 0.01 && t < 900.0) { vec2 g = p.xy / vec2(15.0, 26.0), id = floor(g); vec3 r = hash3(vec3(id, 8.0)); if (r.z > 0.86 && p.z < 46.0 && abs(p.x - townAt) < 360.0) { vec2 q = (g - id - 0.25 - 0.5 * r.xy) * vec2(15.0, 26.0); c += heat(mix(2000.0, 3000.0, r.x)) * lamps * townOn * 3.2 * smoothstep(0.95, 0.4, length(vec2(q.x, 0.6 * q.y))) * smoothstep(1.6, 0.8, abs(p.z - base(p.xy) - 3.0)); } }
    // The far shore, the town on it, and its lights in the haze.
    float ts = (452.0 - o.y) / d.y; vec3 s = o + d * ts;
    if (ts > 0.0 && s.z < 60.0) {
        vec4 w = town(s, px * ts); float m = 1.0 - exp(-ts * 0.0006 * (0.4 + fog) - mist * 0.9 * exp(-max(s.z, 0.0) / 9.0));
        if (w.a > 0.5) { bool lamp_ = max(w.r, w.g) > 0.7 * lamps + 0.5; c = mix(w.rgb, c, (lamp_ ? 0.15 : 0.62) * step(0.5, a) * lamps); c = mix(c, hz, m * (lamp_ ? 0.25 : mix(0.75, 0.35, lamps))); a = 1.0; }
        float bank = 1.6 + 1.3 * n1(vec3(s.x * 0.03, 1.5, 2.5)) + 0.8 * n1(vec3(s.x * 0.21, s.z * 0.3, 2.5)); if (s.z < bank && w.a < 0.5) { c = mix(vec3(0.05, 0.055, 0.03) * (sky + low * 0.5), hz, m); a = 1.0; }
        if (townOn > 0.01) for (int k = -1; k <= 1; k++) { float n = floor(s.x / 26.0) + float(k), dens = smoothstep(340.0, 180.0, abs(n * 26.0 - townAt)) * step(0.15, hash(n)); vec2 q = vec2(s.x - (n + 0.5) * 26.0 - 8.0 * (hash(n + 3.0) - 0.5), s.z - 6.2); float r = length(q); vec3 hue = heat(hash(n + 7.0) > 0.7 ? 4200.0 : 2100.0); c += hue * lamps * dens * townOn * (7.0 * smoothstep(0.42, 0.2, r) + 0.20 / (1.0 + r * r * 0.5) + 0.05 * exp(-r * 0.11)); a = max(a, dens * townOn * lamps * smoothstep(0.42, 0.2, r)); }
    }
    return vec4(c, a);
}`

/** A fir, for the wood and for cards. */
export const FIR = `struct Leaf { bool hit; float z; vec3 n; float ao; float thin; vec3 tint; };
/** A fir: whorls of boughs that hang and turn up at their tips, with needles as a torn edge. q is from its foot. */
void fir(vec2 q, float H, float W, float seed, inout Leaf L) {
    float y = q.y / H; if (y < 0.0 || y > 1.02 || abs(q.x) > W * 2.2) return;
    float N = floor(H * 2.3), v = y * N, own = hash(vec2(seed, 8.5)), skirt = 1.0 + 0.75 * step(0.70, hash(vec2(seed, 4.5))) * smoothstep(0.62, 0.08, y), cut = hash(vec2(seed, 12.5)) < 0.09 ? 0.80 + 0.12 * own : 2.0;
    // Some have a wide skirt, and some have lost their top.
    if (y > cut) return;
    W *= skirt;
    vec4 big = tile(vec3(q * 1.3, seed)), mid = tile(vec3(q * 3.6, seed + 1.0)), fine_ = tile(vec3(q * 9.0, seed + 3.0)); float tear = 0.35 * big.y + 0.75 * mid.y + 0.75 * fine_.y;
    // One side of a tree has more light, and is fuller. Some boughs are gone.
    float side = 1.0 + (own - 0.5) * 0.5 * sign(q.x), thinOut = 0.10 + 0.22 * hash(vec2(seed, 2.5));
    if (y > 0.86 && abs(q.x) < 0.03 + 0.07 * (1.0 - y) * H * (0.5 + fine_.y)) { L.hit = true; L.z = 0.0; L.n = vec3(0.3 * sign(q.x), -0.6, 0.6); L.ao = 0.9; L.thin = 1.0; }
    if (abs(q.x) < 0.011 * H * (1.05 - y) + 0.03) { L.hit = true; L.z = -0.05; L.n = vec3(q.x * 4.0, -0.8, 0.0); L.ao = 0.22; L.thin = 0.0; }
    for (int jj = -2; jj <= 5; jj++) {
        float j = floor(v) + float(jj); if (j < 1.0 || j > N) continue;
        float r1 = hash(vec2(j, seed)), yj = (j + 1.3 * (r1 - 0.5)) / N; if (yj > 0.995 || yj < 0.03) continue;
        float prof = pow(max(1.0 - yj, 0.0), mix(0.62, 0.95, own)) * mix(0.45 + 0.55 * hash(vec2(j, seed + 6.0)), 1.0, smoothstep(0.05, 0.22, yj)) * (0.86 + 0.40 * n1(vec3(yj * 4.0, seed, 2.5 + sign(q.x))));
        for (int k = 0; k < 6; k++) {
            float fk = float(k); vec3 rk = hash3(vec3(j, fk, seed)); if (rk.z < thinOut) continue;
            float az = (fk + rk.x * 0.95) * 1.0472, ca = cos(az), sa = sin(az), R = W * prof * side * (0.42 + 0.72 * rk.y) + 0.10, up = mix(-0.60, 0.42, smoothstep(0.15, 0.97, yj)) + 0.35 * (rk.x - 0.5);
            if (abs(q.x) > R * 1.25 + 0.3 && abs(ca) < 0.4) continue;
            vec2 a = vec2(0.0, yj * H), b = a + vec2(R * ca, R * up), ab = b - a;
            float s = clamp(dot(q - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0); vec2 c = mix(a, b, s) + vec2(0.0, R * (-0.26 * s * (1.0 - s) + 0.10 * s * s)), e = q - c;
            float th = (0.07 + 0.20 * R * (1.0 - 0.72 * s) * (0.4 + 0.6 * smoothstep(0.0, 0.3, s))) * (e.y > 0.0 ? 0.62 : 1.25), m = length(e) - th * (0.85 + 1.25 * tear);
            if (m > 0.0) continue;
            float z = sa * R * s + 0.35 * tear * th; if (L.hit && L.z > z) continue;
            L.hit = true; L.z = z; L.n = normalize(vec3(ca * (0.35 + 0.65 * s), -0.20 - 0.80 * sa, 0.45 + 0.45 * e.y / th) + 0.8 * vec3(fine_.y, mid.y, fine_.w));
            L.ao = (0.14 + 0.86 * smoothstep(0.15, 1.0, length(vec2(q.x, sa * R * s)) / max(W * prof, 0.2))) * (0.60 + 0.40 * smoothstep(-th, th * 0.6, e.y)) * (0.62 + 0.38 * clamp(0.5 + 1.6 * fine_.x + 0.5 * mid.x, 0.0, 1.0)) * (0.50 + 0.50 * (0.5 + 0.5 * sa)); L.thin = smoothstep(0.62, 1.05, abs(q.x) / max(W * prof * side, 0.25)) * smoothstep(-0.5, 0.0, m / th);
        }
    }
}
`

export const WOOD = `${COMMON}${FIR}/** A broadleaf crown: clumps of leaves, with sky between them at the edges. */
void leafy(vec2 q, float H, float W, float seed, inout Leaf L) {
    if (q.y < 0.0 || q.y > H * 1.08 || abs(q.x) > W * 1.35) return;
    vec4 big = tile(vec3(q * 0.55, seed)), mid = tile(vec3(q * 2.0, seed + 2.0)), fine_ = tile(vec3(q * 5.5, seed + 4.0)), dust_ = tile(vec3(q * 14.0, seed + 6.0)); float tear = 0.55 * big.x + 0.60 * mid.y + 0.70 * fine_.y + 0.35 * dust_.y, own = hash(vec2(seed, 8.5));
    float bend = 0.25 * big.y, fork = 0.16 * max(q.y - 0.28 * H, 0.0), tw = 0.016 * H * (1.25 - q.y / H), tx = min(abs(q.x - bend), min(abs(q.x - bend - fork), abs(q.x - bend + fork * 1.2)));
    if (q.y < 0.62 * H && tx < tw) { L.hit = true; L.z = -0.1; L.n = vec3(0.5, -0.6, 0.1); L.ao = 0.30; L.thin = 0.0; L.tint = vec3(0.55, 0.42, 0.34); }
    vec2 m_ = vec2(q.x / W, (q.y - 0.60 * H) / (0.43 * H)); float whole_ = length(m_);
    for (int k = 0; k < 26; k++) {
        float fk = float(k); vec3 r = hash3(vec3(fk, seed, 3.0)), dir = normalize(vec3(r.x - 0.5, r.y - 0.5, (r.z - 0.42)) + 1e-3); float out_ = pow(hash(vec2(fk, seed + 8.0)), 0.36) * (0.72 + 0.55 * hash(vec2(floor(fk / 5.0), seed + 1.0))), rad = W * mix(0.16, 0.36, hash(vec2(fk, seed + 9.0))); vec3 c = vec3(0.0, 0.0, 0.60 * H) + dir * out_ * vec3(W * 0.76, W * 0.66, H * 0.33);
        c.x += (own - 0.5) * 0.25 * (c.z - 0.5 * H); vec2 e = q - c.xz; float far_ = length(e * vec2(1.0, 1.12)), edge = rad * (1.0 + 0.95 * tear); if (far_ > edge) continue;
        float dz = sqrt(max(edge * edge - far_ * far_, 0.0)), z = -c.y + dz + 0.45 * rad * (mid.y + fine_.y); if (L.hit && L.z > z) continue;
        L.hit = true; L.z = z; L.n = normalize(0.55 * vec3(e.x, -dz * 0.9, e.y) / edge + 0.65 * normalize(vec3(m_.x, -0.6, m_.y + 0.2)) + 0.95 * vec3(fine_.y, mid.y, fine_.w) + 0.5 * vec3(dust_.y, 0.0, dust_.w));
        L.ao = (0.22 + 0.78 * smoothstep(-0.9, 0.9, e.y / rad * 0.6 + m_.y * 0.8)) * (0.40 + 0.60 * clamp(0.62 + 1.5 * fine_.x + 1.0 * mid.x + 0.6 * dust_.x, 0.0, 1.0)) * (0.55 + 0.45 * smoothstep(-W * 0.6, W * 0.7, z)); L.thin = smoothstep(0.72, 1.12, whole_); L.tint = vec3(1.0);
    }
}
vec4 light(Ray ray) {
    vec3 o = ray.origin, d = ray.direction, col = vec3(0.0), hz = hazeOf(d); float T = 1.0, c5 = pow(max(dot(d, toSun), 0.0), 5.0);
    const int ROWS = 14;
    for (int i = 0; i < ROWS; i++) {
        float fi = float(i), Y = 112.0 + fi * 5.5 + 0.35 * fi * fi, t = (Y - o.y) / d.y; vec3 P = o + d * t; float back = Y - 112.0, shore = 4.0 * n1(vec3(P.x * 0.011, 2.5, 1.5)), ragged = 3.5 * n1(vec3(P.x * 0.05, fi * 1.3, 6.5)) + 1.6 * n1(vec3(P.x * 0.31, fi * 2.1, 3.5)), X0 = P.x * 120.0 / (Y + 8.0), open_ = smoothstep(openFrom - 6.0, openFrom + 6.0, X0 + ragged + 0.03 * back) * smoothstep(openTo + 7.0, openTo - 7.0, X0 + ragged - 0.05 * back), foot = (0.25 + 0.055 * back + 0.9 * n1(vec3(P.x * 0.02, fi, 1.0)) * step(0.5, fi)) * (1.0 - smoothstep(0.05, 0.85, open_)) - 0.6 * smoothstep(0.6, 1.0, open_), Z = P.z - foot;
        // The haze on the way from the row before, thick at the feet, in wisps.
        float way = i == 0 ? 4.0 : 5.5 + 0.7 * fi, wisp = clamp(1.0 + 1.9 * n1(vec3(P.x * 0.013 + fi * 0.3, P.z * 0.07, fi * 0.37)), 0.05, 2.5), m = 1.0 - exp(-way * (0.0046 * (0.4 + fog) + mist * 0.034 * wisp * exp(-max(P.z - 0.3, 0.0) / 3.4)));
        m *= (1.0 - open_) * smoothstep(38.0, 10.0, P.z);
        col += T * m * mix(hz, mix(hz, sky, 0.35), fi / 13.0); T *= 1.0 - m;
        if (Z > 30.0 || T < 0.004 || open_ > 0.98) continue;
        Leaf L; L.hit = false; L.z = -1e3; L.n = vec3(0.0, -1.0, 0.0); L.ao = 1.0; L.thin = 0.0; L.tint = vec3(1.0); float kind = 0.0, tone = 0.5, top = 1.0;
        float cw = i == 0 ? 4.2 : i < 7 ? 2.2 : 2.6 + 0.05 * fi, g = P.x / cw + fi * 0.37;
        for (int k = -2; k <= 2; k++) {
            float n = floor(g) + float(k); vec4 r = vec4(hash2(vec2(n + seed * 91.0, fi + 0.5)), hash2(vec2(n + 41.0 + seed * 91.0, fi + 2.5))); float zone = n1(vec3(n * cw * 0.019, fi * 0.11, 4.5 + seed)) + 0.25 * (r.w - 0.5);
            float xt = (n + 0.5 - fi * 0.37) * cw * 120.0 / (Y + 8.0), gone = smoothstep(openFrom - 6.0, openFrom + 6.0, xt + 0.03 * back) * smoothstep(openTo + 7.0, openTo - 7.0, xt - 0.05 * back);
            float clump = n1(vec3(n * cw * 0.075, fi * 0.5 + seed, 7.5)); if (r.x < (i == 0 ? 0.34 : i < 4 ? 0.16 : 0.05) + (i < 5 ? 0.75 : 0.3) * smoothstep(0.02, 0.20, clump) + gone * 1.2) continue;
            bool young = fract(r.x * 37.0) < 0.36;
            bool round_ = zone > 0.10; float H = (round_ ? mix(6.5, 12.5, r.y) : mix(9.0, 23.0, r.y * r.y * 0.6 + 0.4 * r.z)) * (i == 0 ? 0.62 : 1.0) * (young ? 0.45 : 1.0) * (1.0 - 0.75 * gone) * (1.0 + 0.45 * n1(vec3(n * cw * 0.03, 1.5, 2.5))), W = round_ ? H * mix(0.36, 0.56, r.z) : H * mix(0.105, 0.185, r.z) * (young ? 1.35 : 1.0), x0 = (n + 0.5 + (r.w < 0.24 ? 0.62 * sign(r.z - 0.5) : 0.95 * (r.z - 0.5)) - fi * 0.37) * cw, lean = (r.w - 0.5) * 0.07;
            vec2 q = vec2(P.x - x0 - lean * Z, Z + 0.4); if (abs(q.x) > W * 2.2 || q.y > H * 1.07) continue;
            Leaf M = L; M.hit = false; M.z = -1e3; M.tint = vec3(1.0);
            float one = n * 1.37 + fi * 19.1 + seed * 7.0; if (round_) leafy(q, H, W, one, M); else fir(q, H, W, one, M);
            M.z += (r.x - 0.5) * 3.0;
            if (M.hit && (!L.hit || M.z > L.z)) { L = M; kind = round_ ? 1.0 : 0.0; tone = r.y; top = clamp(q.y / H, 0.0, 1.0); }
        }
        // Bushes and young trees hide the feet. Behind the last row it is dark.
        vec4 b1 = tile(vec3(P.x * 0.33, fi * 1.7, 1.5)), b2 = tile(vec3(P.xz * 1.6, fi)), b3 = tile(vec3(P.xz * 6.0, fi + 5.0)); float bush = ((i == 0 ? 0.85 : 2.1) + 1.9 * b1.x + 1.0 * b1.y + 0.6 * b2.y + 0.45 * b3.y) * (1.0 - smoothstep(0.0, 0.75, open_)) - 0.8 * smoothstep(0.35, 0.8, open_);
        bool low_ = Z < bush;
        if (low_ && (!L.hit || Z < bush * 0.8)) { L.hit = true; L.n = normalize(vec3(b2.y, -0.5, 0.55) + 0.7 * vec3(b3.y, b2.w, b3.w)); L.ao = (0.18 + 0.62 * smoothstep(-0.2, 1.0, Z / max(bush, 0.3))) * (0.6 + 0.6 * clamp(0.5 + b3.x * 1.6, 0.0, 1.0)); L.thin = smoothstep(0.65, 1.0, Z / max(bush, 0.3)); kind = 2.0; tone = 0.5 + b1.y; top = 0.1; L.tint = vec3(1.0); }
        if (!L.hit && (i == ROWS - 1 && Z < (8.5 + 6.0 * b1.x + 3.0 * b2.y) * (1.0 - smoothstep(0.0, 0.4, open_)) - 0.3)) { L.hit = true; L.ao = 0.12; kind = 0.0; }
        if (!L.hit) continue;
        vec3 leaf = kind > 1.5 ? mix(vec3(0.040, 0.050, 0.018), vec3(0.095, 0.075, 0.030), clamp(tone, 0.0, 1.0)) : kind > 0.5 ? mix(vec3(0.050, 0.072, 0.018), mix(vec3(0.125, 0.092, 0.028), vec3(0.070, 0.082, 0.022), step(0.4, fract(tone * 3.7))) * mix(vec3(1.0), vec3(1.75, 0.92, 0.75), autumn * step(0.3, fract(tone * 5.3))), smoothstep(0.25, 1.0, tone)) : mix(vec3(0.016, 0.029, 0.017), vec3(0.036, 0.052, 0.024), tone);
        leaf *= L.tint; L.n = normalize(L.n);
        // The sun comes to the upper part of a tree, and through gaps to the rest.
        float gapLight = smoothstep(-0.15, 0.25, n1(vec3(P.x * 0.09 + fi, Z * 0.12, fi * 0.7))), seenSun = mix(gapLight * 0.55, 1.0, smoothstep(0.35, 0.80, top)) * (toSun.y > 0.0 ? mix(0.35, 1.0, smoothstep(0.4, 0.95, top)) : 1.0);
        vec3 c = leaf * ((sky * (0.42 + 0.58 * max(L.n.z, 0.0)) * 1.1 + low * 0.34 * (0.6 + 0.4 * max(-L.n.y, 0.0))) * L.ao + sun * max(dot(L.n, toSun), 0.0) * seenSun * (0.30 + 0.70 * L.ao) * 1.15);
        // Before the sun: thin leaves let its light through, and the edges shine.
        c += leaf * vec3(1.5, 1.2, 0.6) * sun * L.thin * (0.05 + (kind > 0.5 ? 0.75 : 1.8) * c5) * max(toSun.y, 0.0) * mix(0.35, 1.0, seenSun);
        col += T * c; T = 0.0; break;
    }
    // The bank: stones and dry grass over the water, and the dark line where it meets its mirror.
    float tb = (111.0 - o.y) / d.y; vec3 B = o + d * tb; vec4 k1 = tile(vec3(B.x * 0.9, B.z * 1.8, 2.5)), k2 = tile(vec3(B.x * 7.0, B.z * 2.2, 4.5)), k3 = tile(vec3(B.x * 0.13, 1.5, 4.5)); float reed = 0.28 + 0.35 * k3.x + 0.22 * k1.y + (0.25 + 0.5 * smoothstep(0.0, 0.3, k3.x)) * max(k2.y, 0.0);
    float bankGone = smoothstep(openFrom - 8.0, openFrom + 1.0, B.x + 4.0 * k3.x) * smoothstep(openTo + 8.0, openTo - 1.0, B.x + 4.0 * k3.x), mb = 1.0 - exp(-12.0 * (0.0046 * (0.4 + fog) + mist * 0.034));
    vec3 day_ = sky * 0.7 + low * 0.45 + sun * 0.3 * max(0.3 - toSun.y, 0.0);
    reed = reed * (1.0 - bankGone) - 0.25 * bankGone;
    if (B.z < reed && bankGone < 0.9) { vec3 g = mix(vec3(0.060, 0.055, 0.045), vec3(0.17, 0.13, 0.06), smoothstep(-0.1, 0.3, k1.x + 0.4 * k2.y)) * day_ * smoothstep(-0.05, 0.22, B.z); col = mix(g, hz, mb); T = 0.0; }
    // Reeds stand at the water line in places: each blade has its own height and lean.
    float zone = smoothstep(0.04, 0.16, n1(vec3(B.x * 0.045, 3.5 + seed, 8.5))) * (1.0 - bankGone);
    if (B.z > 0.0 && B.z < 2.3 && zone > 0.02) for (int k = 0; k < 3; k++) {
        float w = 0.20 + 0.05 * float(k), g = (B.x + float(k) * 0.37) / w, n = floor(g); vec3 r = hash3(vec3(n, float(k), 5.5)); float high = (0.7 + 1.5 * r.x * r.x) * zone, lean = (r.y - 0.5) * 0.5 * B.z * B.z * 0.25;
        if (r.z > 0.25 && B.z < high && abs((g - n - 0.5) * w - lean) < 0.030 * (1.0 - 0.75 * B.z / high)) { vec3 c = mix(vec3(0.06, 0.06, 0.02), vec3(0.17, 0.13, 0.05), r.y) * (day_ + 0.6 * sun * max(toSun.y, 0.0) * pow(max(dot(d, toSun), 0.0), 4.0)) * (0.35 + 0.65 * B.z / high); col = mix(c, hz, mb); T = 0.0; break; }
    }
    float A_ = 1.0 - T;
    return vec4(col / max(A_, 1e-4), A_);
}`
