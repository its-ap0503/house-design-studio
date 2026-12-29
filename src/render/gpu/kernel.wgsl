// The path tracer for the graphics card. It follows native/trace.h and native/shade.h step by step, with the same
// scene, the same random numbers and the same order of drawing them, so that both make the same picture.
// Change one, change the other: `npm run test:pictures` compares them.
//
// All rays go through one call of walk(), because the driver copies a function into every place that calls it,
// and four copies of the ray caster take far too long to compile. So a path is worked off in rounds: first the shadow
// rays of the last surface, then the next stretch of the path, then the surface it meets.

struct Node { lx: vec4f, hx: vec4f, ly: vec4f, hy: vec4f, lz: vec4f, hz: vec4f, child: vec4u, pad: vec4u }
struct Packet { ax: vec4f, ay: vec4f, az: vec4f, bx: vec4f, by: vec4f, bz: vec4f, cx: vec4f, cy: vec4f, cz: vec4f, id: vec4u }

struct Uniforms {
  cam: array<vec4u, 6>,   // Camera of native/kernel.h, 24 words
  job: vec4u,             // first pixel x and y of this batch, first sample, samples
  band: vec4u,            // seed, first row of the picture kept here, end of the batch x and y
  at_a: vec4u,            // where in `geo`: triangles, corners, instances, slots
  at_b: vec4u,            // materials, textures, zones, windows
  at_c: vec4u,            // lamps; numbers of zones, windows, lamps
  sky: vec4u,             // root of the top tree, width, height, unused
  power: vec4f,           // of all lamps, of the sky, cosine of half the sun, unused
  sun_dir: vec4f,
  sun_e: vec4f,
}

@group(0) @binding(0) var<uniform> U: Uniforms;
@group(0) @binding(1) var<storage, read> nodes: array<Node>;
@group(0) @binding(2) var<storage, read> packets: array<Packet>;
@group(0) @binding(3) var<storage, read> geo: array<u32>;
@group(0) @binding(4) var<storage, read> texels: array<u32>;
@group(0) @binding(5) var<storage, read> env: array<f32>;
@group(0) @binding(6) var<storage, read_write> sum: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> extra: array<vec4f>;

const PI = 3.14159265358979;
const INV_PI = 0.318309886183791;
const INF = 1e30;
/// The hills around are scenery. If they shaded the house, one among hills would have no golden evening.
const SUN_REACH = 80.0;
const EMPTY = 0xffffffffu;
const LEAF = 0x80000000u;
const NO_SHADOW = 2u;
const M_GLASS = 1u;
const M_TRANSLUCENT = 2u;
const M_WATER = 4u;
const M_EMISSIVE = 8u;
const CLAY = 1u;
const PORTAL_SHARE = 0.92;
const ZONE_SHARE = 0.85;

fn gf(i: u32) -> f32 { return bitcast<f32>(geo[i]); }
fn g3(i: u32) -> vec3f { return vec3f(gf(i), gf(i + 1u), gf(i + 2u)); }
fn cf(i: u32) -> f32 { return bitcast<f32>(U.cam[i >> 2u][i & 3u]); }
fn c3(i: u32) -> vec3f { return vec3f(cf(i), cf(i + 1u), cf(i + 2u)); }

// ---------- small maths ----------

fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
fn sq(x: f32) -> f32 { return x * x; }
fn lum(a: vec3f) -> f32 { return dot(a, vec3f(0.2126, 0.7152, 0.0722)); }
fn max3(a: vec3f) -> f32 { return max(a.x, max(a.y, a.z)); }
fn cap(c: vec3f, limit: f32) -> vec3f { let m = max3(c); return select(c, c * (limit / m), m > limit); }
fn unit(a: vec3f) -> vec3f { let l = dot(a, a); return select(vec3f(0.0, 1.0, 0.0), a * inverseSqrt(max(l, 1e-24)), l > 1e-24); }
/// Sine and cosine of an angle in turns.
fn turn(t: f32) -> vec2f { let a = (t - floor(t + 0.5)) * 6.28318530718; return vec2f(sin(a), cos(a)); }
fn schlick(f0: f32, c: f32) -> f32 { let k = 1.0 - sat(c); let k2 = k * k; return f0 + (1.0 - f0) * k2 * k2 * k; }
fn mirror(v: vec3f, n: vec3f) -> vec3f { return n * (2.0 * dot(v, n)) - v; }
fn angle2(y: f32, x: f32) -> f32 { if (abs(x) + abs(y) < 1e-20) { return 0.0; } return atan2(y, x); }
fn broken(v: vec3f) -> bool { let x = bitcast<vec3u>(v) & vec3u(0x7f800000u); return any(x == vec3u(0x7f800000u)); }

struct Basis { t: vec3f, b: vec3f }
fn basis(n: vec3f) -> Basis {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let c = n.x * n.y * a;
  return Basis(vec3f(1.0 + s * n.x * n.x * a, s * c, -s * n.x), vec3f(c, s + n.y * n.y * a, -n.y));
}

fn unpack_oct(p: u32) -> vec3f {
  var x = f32(p & 0xffffu) * (2.0 / 65535.0) - 1.0;
  var y = f32(p >> 16u) * (2.0 / 65535.0) - 1.0;
  let z = 1.0 - abs(x) - abs(y);
  let t = max(-z, 0.0);
  x += select(t, -t, x >= 0.0);
  y += select(t, -t, y >= 0.0);
  return unit(vec3f(x, y, z));
}

// ---------- random numbers ----------

var<private> r_seed: u32;
var<private> r_index: u32;
var<private> r_dim: u32;

fn hash(v: u32) -> u32 {
  var x = v;
  x ^= x >> 16u; x *= 0x7feb352du;
  x ^= x >> 15u; x *= 0x846ca68bu;
  x ^= x >> 16u;
  return x;
}
fn mix_in(a: u32, b: u32) -> u32 { return hash(a ^ (b + 0x9e3779b9u + (a << 6u) + (a >> 2u))); }
fn shuffle(v: u32, seed: u32) -> u32 {
  var x = v + seed;
  x ^= x * 0x6c50b47cu;
  x ^= x * 0xb82f1e52u;
  x ^= x * 0xc7afe638u;
  x ^= x * 0x8d22f6e6u;
  return x;
}
/// Second Sobol dimension with its bits the other way round, all steps at once.
fn sobol_rev(i: u32) -> u32 {
  var x = i;
  x ^= (x & 0xffff0000u) >> 16u;
  x ^= (x & 0xff00ff00u) >> 8u;
  x ^= (x & 0xf0f0f0f0u) >> 4u;
  x ^= (x & 0xccccccccu) >> 2u;
  x ^= (x & 0xaaaaaaaau) >> 1u;
  return x;
}
fn to_unit(x: u32) -> f32 { return f32(x >> 8u) * (1.0 / 16777216.0); }
fn rand2() -> vec2f {
  let s = mix_in(r_seed, r_dim);
  r_dim++;
  let i = reverseBits(shuffle(reverseBits(r_index), s));
  return vec2f(to_unit(reverseBits(shuffle(i, hash(s ^ 0x5bd1e995u)))), to_unit(reverseBits(shuffle(sobol_rev(i), hash(s ^ 0x1b873593u)))));
}
fn rand1() -> f32 {
  let s = mix_in(r_seed ^ (r_index * 0x9e3779b9u), r_dim);
  r_dim++;
  return to_unit(s);
}

// ---------- rays against the two-level tree ----------

var<private> h_t: f32;
var<private> h_u: f32;
var<private> h_v: f32;
var<private> h_inst: u32;
var<private> h_prim: u32;
/// Share of light that gets through, for shadow rays.
var<private> through: vec3f;
var<private> st_c: array<u32, 80>;
var<private> st_t: array<f32, 80>;

fn inverse3(d: vec3f) -> vec3f {
  let tiny = select(vec3f(-1e-20), vec3f(1e-20), d >= vec3f(0.0));
  return 1.0 / select(tiny, d, abs(d) > vec3f(1e-20));
}
fn row(at: u32, p: vec4f) -> f32 { return dot(vec4f(gf(at), gf(at + 1u), gf(at + 2u), gf(at + 3u)), p); }
fn move_by(at: u32, p: vec4f) -> vec3f { return vec3f(row(at, p), row(at + 4u, p), row(at + 8u, p)); }
/// Normals go through the transpose of the inverse.
fn turn_normal(at: u32, n: vec3f) -> vec3f { return g3(at) * n.x + g3(at + 4u) * n.y + g3(at + 8u) * n.z; }

fn walk(o: vec3f, d: vec3f, reach: f32, shadow: bool) {
  h_t = reach;
  h_inst = EMPTY;
  through = vec3f(1.0);
  var ro = o;
  var rd = d;
  var inv = inverse3(d);
  var sp = 1u;
  st_c[0] = U.sky.x;
  st_t[0] = 0.0;
  var inside = EMPTY;
  var ground = 0u;
  var node_base = 0u;
  var packet_base = 0u;
  loop {
    if (inside != EMPTY && sp == ground) {
      inside = EMPTY;
      node_base = 0u;
      ro = o;
      rd = d;
      inv = inverse3(d);
    }
    if (sp == 0u) { break; }
    sp--;
    let child = st_c[sp];
    let near = st_t[sp];
    if (near >= h_t) { continue; }
    if ((child & LEAF) == 0u) {
      let n = &nodes[node_base + child];
      let x0 = ((*n).lx - ro.x) * inv.x;
      let x1 = ((*n).hx - ro.x) * inv.x;
      let y0 = ((*n).ly - ro.y) * inv.y;
      let y1 = ((*n).hy - ro.y) * inv.y;
      let z0 = ((*n).lz - ro.z) * inv.z;
      let z1 = ((*n).hz - ro.z) * inv.z;
      let a = max(max(min(x0, x1), min(y0, y1)), max(min(z0, z1), vec4f(0.0)));
      let b = min(min(max(x0, x1), max(y0, y1)), min(max(z0, z1), vec4f(h_t)));
      let c = (*n).child;
      let ok = (a <= b * 1.0000004) & (c != vec4u(EMPTY));
      // Farthest first, so that the nearest is taken next.
      let first = sp;
      for (var i = 0u; i < 4u; i++) {
        if (!ok[i] || sp >= 80u) { continue; }
        var j = sp;
        sp++;
        while (j > first && st_t[j - 1u] < a[i]) { st_t[j] = st_t[j - 1u]; st_c[j] = st_c[j - 1u]; j--; }
        st_t[j] = a[i];
        st_c[j] = c[i];
      }
      continue;
    }
    if (inside == EMPTY) {
      let which = child & ~LEAF;
      let at = U.at_a.z + which * 32u;
      if (shadow && (geo[at + 29u] & NO_SHADOW) != 0u) { continue; }
      inside = which;
      node_base = geo[at + 24u];
      packet_base = geo[at + 25u];
      ro = move_by(at, vec4f(o, 1.0));
      rd = move_by(at, vec4f(d, 0.0));
      inv = inverse3(rd);
      ground = sp;
      st_c[sp] = 0u;
      st_t[sp] = near;
      sp++;
      continue;
    }
    let which = packet_base + (child & ~LEAF);
    let p = &packets[which];
    let px = rd.y * (*p).cz - rd.z * (*p).cy;
    let py = rd.z * (*p).cx - rd.x * (*p).cz;
    let pz = rd.x * (*p).cy - rd.y * (*p).cx;
    let det = (*p).bx * px + (*p).by * py + (*p).bz * pz;
    let one = 1.0 / select(det, vec4f(1.0), det == vec4f(0.0));
    let tx = ro.x - (*p).ax;
    let ty = ro.y - (*p).ay;
    let tz = ro.z - (*p).az;
    let u = (tx * px + ty * py + tz * pz) * one;
    let qx = ty * (*p).bz - tz * (*p).by;
    let qy = tz * (*p).bx - tx * (*p).bz;
    let qz = tx * (*p).by - ty * (*p).bx;
    let v = (rd.x * qx + rd.y * qy + rd.z * qz) * one;
    let t = ((*p).cx * qx + (*p).cy * qy + (*p).cz * qz) * one;
    let hit = (det != vec4f(0.0)) & (u >= vec4f(-1e-6)) & (v >= vec4f(-1e-6)) & (u + v <= vec4f(1.000001)) & (t > vec4f(0.0)) & (t < vec4f(h_t));
    if (!any(hit)) { continue; }
    for (var i = 0u; i < 4u; i++) {
      if (!hit[i]) { continue; }
      if (!shadow) {
        if (t[i] < h_t) { h_t = t[i]; h_u = u[i]; h_v = v[i]; h_inst = inside; h_prim = which * 4u + i; }
        continue;
      }
      let at = U.at_a.z + inside * 32u;
      let slot = geo[U.at_a.x + (geo[at + 26u] + (*p).id[i]) * 4u + 3u];
      let m = U.at_b.x + geo[U.at_a.w + (geo[at + 28u] + slot) * 2u] * 24u;
      if ((geo[m + 18u] & (M_GLASS | M_WATER)) == 0u) { through = vec3f(0.0); return; }
      let n = unit(turn_normal(at, cross(vec3f((*p).bx[i], (*p).by[i], (*p).bz[i]), vec3f((*p).cx[i], (*p).cy[i], (*p).cz[i]))));
      through *= g3(m) * (1.0 - schlick(0.04, abs(dot(n, d))));
      if (max3(through) < 0.004) { through = vec3f(0.0); return; }
    }
  }
}

// ---------- pictures on surfaces, and the sky ----------

struct Corners { i: vec4u, w: vec4f }
fn corners(id: u32, u: f32, v: f32) -> Corners {
  let at = U.at_b.y + id * 4u;
  let offset = geo[at] >> 2u;
  let w = i32(geo[at + 1u]);
  let h = i32(geo[at + 2u]);
  let x = (u - floor(u)) * f32(w) - 0.5;
  let y = (v - floor(v)) * f32(h) - 0.5;
  let x0 = floor(x);
  let y0 = floor(y);
  let fx = x - x0;
  let fy = y - y0;
  var xi = i32(x0);
  var yi = i32(y0);
  if (xi < 0) { xi += w; }
  if (yi < 0) { yi += h; }
  let xj = select(xi + 1, 0, xi + 1 >= w);
  let yj = select(yi + 1, 0, yi + 1 >= h);
  return Corners(vec4u(vec4i(yi * w + xi, yi * w + xj, yj * w + xi, yj * w + xj)) + offset, vec4f((1.0 - fx) * (1.0 - fy), fx * (1.0 - fy), (1.0 - fx) * fy, fx * fy));
}
fn linear(c: vec3f) -> vec3f { return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045)); }
fn tex_color(id: u32, u: f32, v: f32) -> vec3f {
  let q = corners(id, u, v);
  var c = vec3f(0.0);
  for (var k = 0u; k < 4u; k++) { c += linear(unpack4x8unorm(texels[q.i[k]]).xyz) * q.w[k]; }
  return c;
}
fn tex_detail(id: u32, u: f32, v: f32) -> vec4f {
  let q = corners(id, u, v);
  var c = vec4f(0.0);
  for (var k = 0u; k < 4u; k++) { c += unpack4x8unorm(texels[q.i[k]]) * q.w[k]; }
  return c;
}

fn env_texel(px: i32, py: i32) -> vec3f {
  let w = i32(U.sky.y);
  let h = i32(U.sky.z);
  let x = select(select(px, px - w, px >= w), px + w, px < 0);
  let y = clamp(py, 0, h - 1);
  let i = u32(y * w + x) * 3u;
  return vec3f(env[i], env[i + 1u], env[i + 2u]);
}
fn env_uv(d: vec3f) -> vec2f { return vec2f(angle2(d.x, d.z) * (0.5 * INV_PI) + 0.5, acos(clamp(d.y, -1.0, 1.0)) * INV_PI); }
fn env_lookup(d: vec3f) -> vec3f {
  let q = env_uv(d) * vec2f(f32(U.sky.y), f32(U.sky.z)) - 0.5;
  let b = floor(q);
  let f = q - b;
  let i = vec2i(b);
  return mix(mix(env_texel(i.x, i.y), env_texel(i.x + 1, i.y), f.x), mix(env_texel(i.x, i.y + 1), env_texel(i.x + 1, i.y + 1), f.x), f.y);
}
fn cdf_at() -> u32 { return U.sky.y * U.sky.z * 3u; }
fn marg_at() -> u32 { return cdf_at() + (U.sky.y + 1u) * U.sky.z; }
fn env_pdf(d: vec3f) -> f32 {
  let q = env_uv(d);
  let w = U.sky.y;
  let h = U.sky.z;
  let x = min(u32(max(0.0, q.x * f32(w))), w - 1u);
  let y = min(u32(max(0.0, q.y * f32(h))), h - 1u);
  let r = cdf_at() + y * (w + 1u) + x;
  let m = marg_at() + y;
  let px = (env[r + 1u] - env[r]) * f32(w);
  let py = (env[m + 1u] - env[m]) * f32(h);
  return px * py / (2.0 * PI * PI * sqrt(max(1e-6, 1.0 - d.y * d.y)));
}
fn cdf_find(at: u32, n: u32, x: f32) -> u32 {
  var lo = 0u;
  var hi = n;
  while (lo + 1u < hi) {
    let m = (lo + hi) >> 1u;
    if (env[at + m] <= x) { lo = m; } else { hi = m; }
  }
  return lo;
}
fn env_sample(a: f32, b: f32) -> vec3f {
  let y = cdf_find(marg_at(), U.sky.z, a);
  let ya = env[marg_at() + y];
  let yb = env[marg_at() + y + 1u];
  let v = (f32(y) + select(0.5, (a - ya) / max(yb - ya, 1e-30), yb > ya)) / f32(U.sky.z);
  let r = cdf_at() + y * (U.sky.y + 1u);
  let x = cdf_find(r, U.sky.y, b);
  let xa = env[r + x];
  let xb = env[r + x + 1u];
  let u = (f32(x) + select(0.5, (b - xa) / max(xb - xa, 1e-30), xb > xa)) / f32(U.sky.y);
  let s = turn(v * 0.5);
  let p = turn(u - 0.5);
  return vec3f(p.x * s.x, s.y, p.y * s.x);
}

// ---------- windows as light sources: c, hu, u, hv, v, area, n, zone ----------

fn portal_weight(q: u32, p: vec3f, zone: u32) -> f32 {
  let to = g3(q) - p;
  let side = -dot(to, g3(q + 12u));
  if (side <= 0.02) { return 0.0; }
  let d2 = dot(to, to);
  let area = gf(q + 11u);
  let w = area * (side / sqrt(d2) + 0.05) / (d2 + area * 0.5);
  return select(w * 0.12, w, geo[q + 15u] == zone);
}
fn portal_pdf(p: vec3f, d: vec3f, zone: u32, total: f32) -> f32 {
  if (total <= 0.0) { return 0.0; }
  var s = 0.0;
  for (var i = 0u; i < U.at_c.z; i++) {
    let q = U.at_b.w + i * 16u;
    let n = g3(q + 12u);
    let cosn = -dot(d, n);
    if (cosn <= 1e-4) { continue; }
    let to = g3(q) - p;
    let t = -dot(to, n) / cosn;
    if (t <= 1e-3) { continue; }
    let h = d * t - to;
    if (abs(dot(h, g3(q + 4u))) > gf(q + 3u) || abs(dot(h, g3(q + 8u))) > gf(q + 7u)) { continue; }
    s += portal_weight(q, p, zone) * t * t / (cosn * gf(q + 11u));
  }
  return s / total;
}
fn portal_total(p: vec3f, zone: u32) -> f32 {
  var w = 0.0;
  for (var i = 0u; i < U.at_c.z; i++) { w += portal_weight(U.at_b.w + i * 16u, p, zone); }
  return w;
}
fn sky_pdf(p: vec3f, d: vec3f, zone: u32, total: f32) -> f32 {
  if (total <= 0.0) { return env_pdf(d); }
  return (1.0 - PORTAL_SHARE) * env_pdf(d) + PORTAL_SHARE * portal_pdf(p, d, zone, total);
}

// ---------- surfaces ----------

struct Surf {
  p: vec3f, ng: vec3f, n: vec3f, base: vec3f, emit: vec3f,
  rough: f32, metal: f32, coat: f32, coat_rough: f32, sheen: f32, transl: f32, ior: f32, flags: u32, zone: u32,
}

fn fetch_surface(o: vec3f, d: vec3f) -> Surf {
  var q: Surf;
  let at = U.at_a.z + h_inst * 32u;
  let pk = &packets[h_prim >> 2u];
  let lane = h_prim & 3u;
  let tri = U.at_a.x + (geo[at + 26u] + (*pk).id[lane]) * 4u;
  let slot = U.at_a.w + (geo[at + 28u] + geo[tri + 3u]) * 2u;
  let m = U.at_b.x + geo[slot] * 24u;
  let vb = geo[at + 27u];
  let a = U.at_a.y + (vb + geo[tri]) * 3u;
  let b = U.at_a.y + (vb + geo[tri + 1u]) * 3u;
  let c = U.at_a.y + (vb + geo[tri + 2u]) * 3u;
  let w0 = 1.0 - h_u - h_v;
  let e1 = vec3f((*pk).bx[lane], (*pk).by[lane], (*pk).bz[lane]);
  let e2 = vec3f((*pk).cx[lane], (*pk).cy[lane], (*pk).cz[lane]);
  var ng = unit(turn_normal(at, cross(e1, e2)));
  var n = unit(turn_normal(at, unpack_oct(geo[a]) * w0 + unpack_oct(geo[b]) * h_u + unpack_oct(geo[c]) * h_v));
  let back = dot(ng, d) > 0.0;
  if (back) { ng = -ng; }
  if (dot(n, ng) < 0.0) { n = -n; }

  let ta = vec2f(gf(a + 1u), gf(a + 2u));
  let tb = vec2f(gf(b + 1u), gf(b + 2u));
  let tc = vec2f(gf(c + 1u), gf(c + 2u));
  let uv = ta * w0 + tb * h_u + tc * h_v;
  let uv_cos = gf(m + 13u);
  let uv_sin = gf(m + 14u);
  let uu = (uv.x * uv_cos - uv.y * uv_sin) * gf(m + 12u);
  let vv = (uv.x * uv_sin + uv.y * uv_cos) * gf(m + 12u);
  let flags = geo[m + 18u];
  let clay = (U.cam[5].w & CLAY) != 0u;
  let color_tex = bitcast<i32>(geo[m + 16u]);
  let detail_tex = bitcast<i32>(geo[m + 17u]);

  q.p = o + d * h_t;
  q.base = g3(m);
  q.rough = gf(m + 3u);
  if (clay) {
    if ((flags & (M_GLASS | M_WATER)) == 0u) { q.base = vec3f(0.72, 0.71, 0.69); q.rough = 0.9; }
  } else if (color_tex >= 0) { q.base = tex_color(u32(color_tex), uu, vv); }
  if (detail_tex >= 0) {
    let dt = tex_detail(u32(detail_tex), uu, vv);
    if (!clay) { q.rough = dt.z; }
    let nx = (dt.x * 2.0 - 1.0) * gf(m + 15u);
    let ny = (dt.y * 2.0 - 1.0) * gf(m + 15u);
    let du = vec2f(tb.x - ta.x, tc.x - ta.x);
    let dv = vec2f(tb.y - ta.y, tc.y - ta.y);
    let det = du.x * dv.y - du.y * dv.x;
    if (nx * nx + ny * ny > 1e-6 && abs(det) > 1e-12) {
      let s = select(-1.0, 1.0, det > 0.0);
      let t0 = move_by(at + 12u, vec4f((e1 * dv.y - e2 * dv.x) * s, 0.0));
      let b0 = move_by(at + 12u, vec4f((e2 * du.x - e1 * du.y) * s, 0.0));
      var t = t0 * uv_cos - b0 * uv_sin;
      var bt = t0 * uv_sin + b0 * uv_cos;
      t = unit(t - n * dot(t, n));
      bt = unit(bt - n * dot(bt, n));
      n = unit(n * sqrt(max(0.04, 1.0 - nx * nx - ny * ny)) + t * nx + bt * ny);
    }
  }
  // Keep the shading normal on the viewer's side.
  let nv = -dot(n, d);
  if (nv < 0.03) { n = unit(n - d * (0.03 - nv)); }
  q.ng = ng;
  q.n = n;
  q.metal = gf(m + 4u);
  q.coat = gf(m + 7u);
  q.coat_rough = gf(m + 19u);
  q.sheen = gf(m + 8u);
  q.transl = select(0.0, gf(m + 5u), (flags & M_TRANSLUCENT) != 0u);
  q.ior = gf(m + 6u);
  q.flags = flags;
  q.zone = geo[slot + 1u];
  q.emit = select(g3(m + 9u), vec3f(0.0), back);
  if ((flags & M_EMISSIVE) != 0u && color_tex >= 0) { q.emit *= q.base; }
  return q;
}

// ---------- reflection: diffuse, sheen, translucency, GGX and clear coat ----------

struct Lobes {
  n: vec3f, t: vec3f, b: vec3f, v: vec3f, diff: vec3f, f0: vec3f,
  a: f32, a2: f32, ac: f32, ac2: f32, nv: f32, transl: f32, coat: f32, sheen: f32,
  p_diff: f32, p_trans: f32, p_spec: f32, p_coat: f32,
}
var<private> L: Lobes;
/// Density of the last pair of directions given to eval_lobes().
var<private> e_pdf: f32;

fn ggx_d(a2: f32, nh: f32) -> f32 { let k = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * k * k + 1e-20); }
fn smith(a2: f32, c: f32) -> f32 { return sqrt(a2 + (1.0 - a2) * c * c); }

fn make_lobes(q: Surf, view: vec3f) {
  L.n = q.n;
  L.v = view;
  let s = basis(q.n);
  L.t = s.t;
  L.b = s.b;
  L.nv = clamp(dot(q.n, view), 0.001, 1.0);
  L.a = sq(clamp(q.rough, 0.03, 1.0));
  L.a2 = L.a * L.a;
  L.ac = sq(clamp(q.coat_rough, 0.03, 1.0));
  L.ac2 = L.ac * L.ac;
  L.f0 = mix(vec3f(sq((q.ior - 1.0) / (q.ior + 1.0))), q.base, q.metal);
  L.diff = q.base * (1.0 - q.metal);
  L.transl = q.transl;
  L.coat = q.coat;
  L.sheen = q.sheen;
  let fs = schlick(lum(L.f0), L.nv);
  let fc = q.coat * schlick(0.04, L.nv);
  let wd = lum(L.diff) * (1.0 - fs * (1.0 - q.metal)) + q.sheen * 0.15;
  let under = 1.0 - fc;
  let whole = fc + under * (wd + fs) + 1e-6;
  L.p_coat = fc / whole;
  L.p_spec = under * fs / whole;
  let pd = under * wd / whole;
  L.p_trans = pd * L.transl;
  L.p_diff = pd - L.p_trans;
}

fn eval_lobes(wi: vec3f) -> vec3f {
  let nl = dot(L.n, wi);
  if (nl <= 0.0) {
    e_pdf = L.p_trans * -nl * INV_PI;
    return L.diff * (L.transl * -nl * INV_PI);
  }
  let h = unit(L.v + wi);
  let nh = sat(dot(L.n, h));
  let fk = 1.0 - sat(dot(L.v, h));
  let f5 = sq(sq(fk)) * fk;
  let f = L.f0 + (1.0 - L.f0) * f5;
  let d = ggx_d(L.a2, nh);
  let gv = smith(L.a2, L.nv);
  let spec = f * (d * 0.5 / (nl * gv + L.nv * smith(L.a2, nl) + 1e-9));
  var p = L.p_diff * nl * INV_PI + L.p_spec * d * 0.5 / (L.nv + gv + 1e-9);
  let l0 = lum(L.f0);
  let fd = l0 + (1.0 - l0) * sq(sq(1.0 - nl)) * (1.0 - nl) * (1.0 - L.a * 0.5);
  var diff = L.diff * (INV_PI * (1.0 - L.transl) * (1.0 - fd * 0.9));
  if (L.sheen > 0.0) { diff += (L.diff * 0.6 + 0.4) * (L.sheen * (0.25 * sq(sq(fk)) + 0.05 * sq(1.0 - nl))); }
  var r = diff + spec;
  if (L.coat > 0.0) {
    let fc = L.coat * (0.04 + 0.96 * f5);
    let dc = ggx_d(L.ac2, nh);
    let cv = smith(L.ac2, L.nv);
    r = r * (1.0 - fc) + vec3f(fc * dc * 0.5 / (nl * cv + L.nv * smith(L.ac2, nl) + 1e-9));
    p += L.p_coat * dc * 0.5 / (L.nv + cv + 1e-9);
  }
  e_pdf = p;
  return r * nl;
}

fn ggx_dir(alpha: f32, a: f32, b: f32) -> vec3f {
  let v = vec3f(dot(L.v, L.t), dot(L.v, L.b), max(dot(L.v, L.n), 1e-4));
  let vh = unit(vec3f(alpha * v.x, alpha * v.y, v.z));
  let p = turn(a);
  let z = (1.0 - b) * (1.0 + vh.z) - vh.z;
  let sn = sqrt(sat(1.0 - z * z));
  let c = vec3f(sn * p.y + vh.x, sn * p.x + vh.y, z + vh.z);
  let h = unit(vec3f(alpha * c.x, alpha * c.y, max(c.z, 1e-6)));
  return unit(mirror(L.v, L.t * h.x + L.b * h.y + L.n * h.z));
}
fn sample_lobes(pick: f32, a: f32, b: f32) -> vec3f {
  if (pick < L.p_diff + L.p_trans) {
    let s = turn(b) * sqrt(a);
    return unit(L.t * s.y + L.b * s.x + L.n * (sqrt(max(0.0, 1.0 - a)) * select(-1.0, 1.0, pick < L.p_diff)));
  }
  return ggx_dir(select(L.ac, L.a, pick - L.p_diff - L.p_trans < L.p_spec), a, b);
}
fn mis(a: f32, b: f32) -> f32 { let x = a * a; let y = b * b; return select(0.0, x / (x + y), x + y > 0.0); }
fn lift(p: vec3f, ng: vec3f, dir: vec3f) -> vec3f {
  let e = 2e-4 + max3(abs(p)) * 3e-6;
  return p + ng * select(-e, e, dot(ng, dir) >= 0.0);
}

// ---------- lamps: v0, area, e1, prob, e2, alias, rad, zone, gprob, galias; zones: first, count, power ----------

fn zone_power(zone: u32) -> f32 { return select(0.0, gf(U.at_b.z + min(zone, U.at_c.y - 1u) * 4u + 2u), zone < U.at_c.y); }
fn lamp_area_pdf(l: f32, lamp_zone: u32, zone: u32) -> f32 {
  let own = zone_power(zone);
  let share = select(0.0, ZONE_SHARE, own > 0.0);
  var p = (1.0 - share) * l / max(U.power.x, 1e-20);
  if (share > 0.0 && lamp_zone == zone) { p += share * l / own; }
  return p;
}

struct LampPick { dir: vec3f, rad: vec3f, dist: f32, pdf: f32, w: f32 }
fn pick_lamp(p: vec3f, zone: u32, tries: u32) -> LampPick {
  var out: LampPick;
  var total = 0.0;
  var best = 0.0;
  let rough = L.a > 0.16 && L.coat <= 0.0;
  let z = U.at_b.z + min(zone, U.at_c.y - 1u) * 4u;
  let share = select(0.0, ZONE_SHARE, zone_power(zone) > 0.0);
  for (var k = 0u; k < tries; k++) {
    let a = rand1();
    let c = rand1();
    var i: u32;
    if (a < share) {
      let x = a / share * f32(geo[z + 1u]);
      let j = min(u32(x), geo[z + 1u] - 1u);
      let g = U.at_c.x + (geo[z] + j) * 20u;
      i = geo[z] + select(geo[g + 11u], j, x - f32(j) < gf(g + 7u));
    } else {
      let x = (a - share) / (1.0 - share) * f32(U.at_c.w);
      let j = min(u32(x), U.at_c.w - 1u);
      let g = U.at_c.x + j * 20u;
      i = select(geo[g + 17u], j, x - f32(j) < gf(g + 16u));
    }
    let g = U.at_c.x + i * 20u;
    let d = rand1();
    let su = sqrt(c);
    let e1 = g3(g + 4u);
    let e2 = g3(g + 8u);
    let to = g3(g) + e1 * (1.0 - su) + e2 * (d * su) - p;
    let d2 = dot(to, to);
    if (d2 < 1e-8) { continue; }
    let dist = sqrt(d2);
    let w = to / dist;
    let cl = -dot(unit(cross(e1, e2)), w);
    if (cl <= 1e-4) { continue; }
    let rad = g3(g + 12u);
    let lm = lum(rad);
    let pdf = lamp_area_pdf(lm, geo[g + 15u], zone) * d2 / cl;
    var goal: f32;
    if (rough) {
      let nl = dot(L.n, w);
      goal = select(-nl * L.transl, nl, nl > 0.0) * lm;
    } else { goal = lum(eval_lobes(w)) * lm; }
    if (goal <= 0.0 || pdf <= 0.0) { continue; }
    let wt = goal / pdf;
    total += wt;
    if (rand1() * total < wt) {
      out.dir = w; out.rad = rad; out.dist = dist; out.pdf = pdf;
      best = goal;
    }
  }
  out.w = select(0.0, total / (f32(tries) * max(best, 1e-30)), best > 0.0);
  return out;
}

// ---------- the path ----------

struct Ray { o: vec3f, reach: f32, d: vec3f, on: bool }
/// Shadow rays to the sun, the sky and a lamp, and what each brings if nothing is in the way.
var<private> s_ray: array<Ray, 3>;
var<private> s_light: array<vec3f, 3>;

/// Chooses where the light on a surface is asked for.
fn ask_lights(q: Surf, depth: u32) {
  if (U.sun_e.x + U.sun_e.y + U.sun_e.z > 0.0) {
    let r = rand2();
    let cz = 1.0 - r.x * (1.0 - U.power.z);
    let s = turn(r.y) * sqrt(max(0.0, 1.0 - cz * cz));
    let b = basis(U.sun_dir.xyz);
    let w = unit(b.t * s.y + b.b * s.x + U.sun_dir.xyz * cz);
    let f = eval_lobes(w);
    if (max3(f) > 1e-6 && (dot(q.ng, w) > 0.0 || L.transl > 0.0)) {
      s_ray[0] = Ray(lift(q.p, q.ng, w), SUN_REACH, w, true);
      s_light[0] = f * U.sun_e.xyz;
    }
  }
  if (U.power.y > 0.0) {
    let r = rand2();
    let pick = rand1();
    var total = 0.0;
    if (q.zone != 0u) { total = portal_total(q.p, q.zone); }
    var w = vec3f(0.0);
    var ok = true;
    if (total > 0.0 && pick < PORTAL_SHARE) {
      var x = pick / PORTAL_SHARE * total;
      var g = EMPTY;
      for (var i = 0u; i < U.at_c.z; i++) {
        let k = portal_weight(U.at_b.w + i * 16u, q.p, q.zone);
        if (k <= 0.0) { continue; }
        g = U.at_b.w + i * 16u;
        x -= k;
        if (x <= 0.0) { break; }
      }
      if (g != EMPTY) { w = unit(g3(g) + g3(g + 4u) * ((r.x * 2.0 - 1.0) * gf(g + 3u)) + g3(g + 8u) * ((r.y * 2.0 - 1.0) * gf(g + 7u)) - q.p); } else { ok = false; }
    } else { w = env_sample(r.x, r.y); }
    if (ok) {
      let f = eval_lobes(w);
      let pb = e_pdf;
      if (max3(f) > 1e-6 && (dot(q.ng, w) > 0.0 || L.transl > 0.0)) {
        let ps = sky_pdf(q.p, w, q.zone, total);
        if (ps > 0.0) {
          s_ray[1] = Ray(lift(q.p, q.ng, w), INF, w, true);
          s_light[1] = f * env_lookup(w) * (mis(ps, pb) / ps);
        }
      }
    }
  }
  if (U.at_c.w > 0u) {
    let g = pick_lamp(q.p, q.zone, select(4u, 8u, depth == 0u));
    if (g.w > 0.0 && (dot(q.ng, g.dir) > 0.0 || L.transl > 0.0)) {
      let f = eval_lobes(g.dir);
      s_ray[2] = Ray(lift(q.p, q.ng, g.dir), g.dist * 0.999 - 2e-4, g.dir, true);
      s_light[2] = f * g.rad * (g.w * mis(g.pdf, e_pdf));
    }
  }
}

struct Seen { light: vec3f, albedo: vec3f, normal: vec3f, depth: f32 }

fn radiance(o0: vec3f, d0: vec3f) -> Seen {
  var seen: Seen;
  seen.depth = -1.0;
  var known = false;
  var o = o0;
  var d = d0;
  var thr = vec3f(1.0);
  var pdf = 0.0;
  var came = o0;
  var zone = 0u;
  var window_total = 0.0;
  var depth = 0u;
  var passes = 0u;
  var wet = false;
  var split = 0u;
  var ro = o0;
  var rd = d0;
  var rthr = vec3f(0.0);
  let most = U.cam[4].w;
  let clamp_at = cf(20u);
  // Light on the last surface, waiting for its shadow rays.
  var waiting = false;
  var w_thr = vec3f(0.0);
  var w_limit = 0.0;
  var live = true;

  for (var round = 0u; round < 96u; round++) {
    var direct = vec3f(0.0);
    for (var i = 0u; i < 4u; i++) {
      var ray = Ray(o, INF, d, live);
      if (i < 3u) { ray = s_ray[i]; }
      if (!ray.on) { continue; }
      walk(ray.o, ray.d, ray.reach, i < 3u);
      if (i < 3u) {
        direct += s_light[i] * through;
        s_ray[i].on = false;
      }
    }
    if (waiting) {
      seen.light += cap(w_thr * direct, w_limit);
      waiting = false;
    }
    if (!live) { break; }

    // One stretch of the path. `ended` when it goes no further.
    var ended = false;
    let limit = select(clamp_at, INF, depth == 0u);
    if (h_inst == EMPTY) {
      ended = true;
      if (!(depth == 0u && (U.cam[5].w & 4u) != 0u)) {
        var e = vec3f(0.0);
        if (U.power.y > 0.0) { e = env_lookup(d); }
        if (pdf <= 0.0 && dot(d, U.sun_dir.xyz) > U.power.z) { e += cap(U.sun_e.xyz / (2.0 * PI * (1.0 - U.power.z)), 2000.0); }
        var w = 1.0;
        if (pdf > 0.0) { w = mis(pdf, sky_pdf(came, d, zone, window_total)); }
        seen.light += cap(thr * e * w, limit);
        if (!known) { seen.albedo = min(thr, vec3f(1.0)); known = true; }
      }
    } else {
      let q = fetch_surface(o, d);
      if (seen.depth < 0.0) { seen.depth = h_t; }
      if (wet) { thr *= exp(vec3f(-0.45, -0.09, -0.06) * h_t); }
      if ((q.flags & M_GLASS) != 0u) {
        var f = schlick(0.04, abs(dot(q.n, d)));
        passes++;
        if (passes > 24u) { ended = true; } else {
          var bounced = false;
          if (depth == 0u) {
            if (split == 0u) {
              f = min(0.98, 2.0 * f / (1.0 + f));
              split = 1u;
              rd = unit(mirror(-d, q.n));
              ro = lift(q.p, q.ng, rd);
              rthr = thr * f;
            } else { f = 0.0; }
          } else if (rand1() < f) {
            d = unit(mirror(-d, q.n));
            o = lift(q.p, q.ng, d);
            pdf = 0.0;
            came = q.p;
            depth++;
            bounced = true;
            if (depth > most) { ended = true; }
          }
          if (!bounced) {
            thr *= q.base;
            if (split != 0u && depth == 0u) { thr *= 1.0 - f; }
            if (q.rough > 0.25) {
              let r = rand2();
              var g = q;
              g.n = d;
              make_lobes(g, d);
              d = ggx_dir(q.rough * q.rough * 0.5, r.x, r.y);
              pdf = 0.0;
            }
            o = lift(q.p, q.ng, d);
          }
        }
      } else if ((q.flags & M_WATER) != 0u) {
        passes++;
        if (passes > 24u) { ended = true; } else {
          let c = abs(dot(q.n, d));
          let eta = select(1.0 / 1.33, 1.33, wet);
          let k = 1.0 - eta * eta * (1.0 - c * c);
          var f = 1.0;
          if (k > 0.0) { f = schlick(0.02, select(c, sqrt(k), wet)); }
          if (rand1() < f) { d = unit(mirror(-d, q.n)); } else {
            d = unit(d * eta + q.n * (eta * c - sqrt(max(k, 0.0))));
            wet = !wet;
          }
          o = lift(q.p, q.ng, d);
          pdf = 0.0;
          came = q.p;
          depth++;
          if (depth > most) { ended = true; }
        }
      } else {
        if ((q.flags & M_EMISSIVE) != 0u && !(depth == 0u && (U.cam[5].w & 2u) != 0u)) {
          var w = 1.0;
          if (pdf > 0.0 && U.at_c.w > 0u) {
            let far = q.p - came;
            w = mis(pdf, lamp_area_pdf(lum(q.emit), q.zone, zone) * dot(far, far) / max(abs(dot(q.ng, d)), 1e-4));
          }
          seen.light += cap(thr * q.emit * w, limit);
        }
        make_lobes(q, -d);
        if (!known && !(q.metal > 0.5 && q.rough < 0.12)) {
          let al = select(L.diff + L.f0 * q.metal, vec3f(1.0), (q.flags & M_EMISSIVE) != 0u);
          seen.albedo = thr * min(al, vec3f(1.0));
          seen.normal = q.n;
          known = true;
        }
        if (depth >= most) { ended = true; } else {
          ask_lights(q, depth);
          waiting = s_ray[0].on || s_ray[1].on || s_ray[2].on;
          w_thr = thr;
          w_limit = select(limit, 60.0, depth == 0u);
          let r = rand2();
          let wi = sample_lobes(rand1(), r.x, r.y);
          let f = eval_lobes(wi);
          let p = e_pdf;
          if (p <= 1e-9 || (dot(q.ng, wi) <= 0.0 && dot(L.n, wi) > 0.0)) { ended = true; } else {
            thr *= f / p;
            if (depth >= 1u) {
              let stay = min(0.95, max3(thr) * 1.2);
              if (rand1() >= stay) { ended = true; } else { thr /= stay; }
            }
            if (!ended) {
              o = lift(q.p, q.ng, wi);
              d = wi;
              pdf = p;
              came = q.p;
              zone = q.zone;
              window_total = 0.0;
              if (zone != 0u) { window_total = portal_total(came, zone); }
              depth++;
            }
          }
        }
      }
    }
    if (ended) {
      if (split == 1u && max3(rthr) > 0.0) {
        // Now the reflection in the first pane.
        split = 2u;
        o = ro; d = rd; thr = rthr; pdf = 0.0; came = ro; wet = false; passes = 0u; depth = 1u;
      } else {
        live = false;
        if (!waiting) { break; }
      }
    }
  }
  return seen;
}

struct Start { o: vec3f, d: vec3f }
fn camera_ray(px: f32, py: f32, la: f32, lb: f32) -> Start {
  let pos = c3(0u);
  let right = c3(3u);
  let up = c3(6u);
  let fwd = c3(9u);
  let mode = U.cam[4].x;
  let x = px / f32(U.cam[4].y) * 2.0 - 1.0 + cf(21u);
  let y = 1.0 - py / f32(U.cam[4].z) * 2.0 + cf(22u);
  if (mode == 2u) {
    let p = turn(x * 0.5);
    let t = turn(y * 0.25);
    return Start(pos, unit(fwd * (p.y * t.y) + right * (p.x * t.y) + vec3f(0.0, t.x, 0.0)));
  }
  if (mode == 1u) { return Start(pos + right * (x * cf(12u)) + up * (y * cf(13u)), fwd); }
  let dir = fwd + right * (x * cf(12u)) + up * (y * cf(13u));
  if (cf(14u) > 0.0) {
    let s = turn(lb) * (sqrt(la) * cf(14u) * 0.5);
    let o = pos + right * s.y + up * s.x;
    return Start(o, unit(pos + dir * cf(15u) - o));
  }
  return Start(pos, unit(dir));
}

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3u) {
  let x = U.job.x + id.x;
  let y = U.job.y + id.y;
  if (x >= U.band.z || y >= U.band.w) { return; }
  let i = (y - U.band.y) * U.cam[4].y + x;
  var s = vec4f(0.0);
  var e0 = vec4f(0.0);
  var e1 = vec4f(0.0);
  let seed = mix_in(mix_in(x + 1u, y + 1u), U.band.x);
  for (var k = 0u; k < U.job.w; k++) {
    r_seed = seed;
    r_index = U.job.z + k;
    r_dim = 0u;
    let a = rand2();
    let l = rand2();
    // Tent filter a little over a pixel wide.
    let f = select(1.0 - sqrt(2.0 - 2.0 * a), sqrt(2.0 * a) - 1.0, a < vec2f(0.5));
    let c = camera_ray(f32(x) + 0.5 + f.x * 0.75, f32(y) + 0.5 + f.y * 0.75, l.x, l.y);
    let q = radiance(c.o, c.d);
    if (!broken(q.light)) { let m = lum(q.light); s += vec4f(q.light, m * m); }
    let hit = select(0.0, 1.0, q.depth > 0.0);
    e0 += vec4f(q.albedo, max(q.depth, 0.0));
    e1 += vec4f(q.normal, hit);
  }
  sum[i] += s;
  extra[i * 2u] += e0;
  extra[i * 2u + 1u] += e1;
}
