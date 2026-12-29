/* Surfaces, lights and the path integral. */
#ifndef SHADE_H
#define SHADE_H
#include "trace.h"

/* ---------- random numbers: Owen-scrambled Sobol points, padded two dimensions at a time ---------- */

typedef struct { u32 seed, index, dim; } Rng;

INLINE u32 rev32(u32 x) {
  x = (x >> 16) | (x << 16);
  x = ((x & 0xff00ff00u) >> 8) | ((x & 0x00ff00ffu) << 8);
  x = ((x & 0xf0f0f0f0u) >> 4) | ((x & 0x0f0f0f0fu) << 4);
  x = ((x & 0xccccccccu) >> 2) | ((x & 0x33333333u) << 2);
  return ((x & 0xaaaaaaaau) >> 1) | ((x & 0x55555555u) << 1);
}
/* Hash of Laine and Karras (2011), used for Owen scrambling as Burley describes (2020). */
INLINE u32 lk_perm(u32 x, u32 seed) {
  x += seed;
  x ^= x * 0x6c50b47cu;
  x ^= x * 0xb82f1e52u;
  x ^= x * 0xc7afe638u;
  x ^= x * 0x8d22f6e6u;
  return x;
}
INLINE u32 sobol_y(u32 i) {
  u32 r = 0;
  for (u32 v = 0x80000000u; i; i >>= 1, v ^= v >> 1) if (i & 1u) r ^= v;
  return r;
}
INLINE float to_unit(u32 x) { return (float)(x >> 8) * (1.f / 16777216.f); }

INLINE void rand2(Rng *r, float *a, float *b) {
  u32 s = hash_combine(r->seed, r->dim++);
  u32 i = rev32(lk_perm(rev32(r->index), s));
  *a = to_unit(rev32(lk_perm(i, hash_u32(s ^ 0x5bd1e995u)))); /* reversing twice cancels for dimension 0 */
  *b = to_unit(rev32(lk_perm(rev32(sobol_y(i)), hash_u32(s ^ 0x1b873593u))));
}
INLINE float rand1(Rng *r) {
  u32 s = hash_combine(r->seed ^ (r->index * 0x9e3779b9u), r->dim++);
  return to_unit(s);
}

/* ---------- textures and sky ---------- */

static float srgb_table[256];
static void init_tables(void) {
  for (int i = 0; i < 256; i++) {
    float x = (float)i / 255.f;
    srgb_table[i] = x <= 0.04045f ? x / 12.92f : pow1((x + 0.055f) / 1.055f, 2.4f);
  }
}

INLINE void tex_corners(const Texture *t, float u, float v, u32 *i, float *fx, float *fy) {
  float x = (u - ffloor(u)) * (float)t->w - 0.5f, y = (v - ffloor(v)) * (float)t->h - 0.5f;
  float x0 = ffloor(x), y0 = ffloor(y);
  *fx = x - x0; *fy = y - y0;
  int xi = (int)x0, yi = (int)y0;
  if (xi < 0) xi += (int)t->w;
  if (yi < 0) yi += (int)t->h;
  int xj = xi + 1 >= (int)t->w ? 0 : xi + 1, yj = yi + 1 >= (int)t->h ? 0 : yi + 1;
  i[0] = t->offset + 4u * (u32)(yi * (int)t->w + xi);
  i[1] = t->offset + 4u * (u32)(yi * (int)t->w + xj);
  i[2] = t->offset + 4u * (u32)(yj * (int)t->w + xi);
  i[3] = t->offset + 4u * (u32)(yj * (int)t->w + xj);
}

INLINE V3 tex_color(const Scene *s, i32 id, float u, float v) {
  u32 i[4];
  float fx, fy;
  tex_corners(&s->textures[id], u, v, i, &fx, &fy);
  float w[4] = {(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy};
  V3 c = v3(0, 0, 0);
  for (int k = 0; k < 4; k++) {
    const u8 *p = s->texels + i[k];
    c = mad3(c, v3(srgb_table[p[0]], srgb_table[p[1]], srgb_table[p[2]]), w[k]);
  }
  return c;
}

INLINE void tex_detail(const Scene *s, i32 id, float u, float v, float *out) {
  u32 i[4];
  float fx, fy;
  tex_corners(&s->textures[id], u, v, i, &fx, &fy);
  float w[4] = {(1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy};
  for (int c = 0; c < 4; c++) out[c] = 0.f;
  for (int k = 0; k < 4; k++) {
    const u8 *p = s->texels + i[k];
    for (int c = 0; c < 4; c++) out[c] += (float)p[c] * w[k] * (1.f / 255.f);
  }
}

INLINE V3 env_texel(const Scene *s, int x, int y) {
  int w = (int)s->env_w, h = (int)s->env_h;
  x = x < 0 ? x + w : x >= w ? x - w : x;
  y = y < 0 ? 0 : y >= h ? h - 1 : y;
  const float *p = s->env + 3 * (y * w + x);
  return v3(p[0], p[1], p[2]);
}

INLINE V3 env_lookup(const Scene *s, V3 d) {
  float u = atan2_1(d.x, d.z) * (0.5f * INV_PI) + 0.5f;
  float v = acos1(clamp1(d.y, -1.f, 1.f)) * INV_PI;
  float x = u * (float)s->env_w - 0.5f, y = v * (float)s->env_h - 0.5f;
  float x0 = ffloor(x), y0 = ffloor(y);
  float fx = x - x0, fy = y - y0;
  int xi = (int)x0, yi = (int)y0;
  V3 a = lerp3(env_texel(s, xi, yi), env_texel(s, xi + 1, yi), fx);
  V3 b = lerp3(env_texel(s, xi, yi + 1), env_texel(s, xi + 1, yi + 1), fx);
  return lerp3(a, b, fy);
}

INLINE float env_pdf(const Scene *s, V3 d) {
  float u = atan2_1(d.x, d.z) * (0.5f * INV_PI) + 0.5f;
  float v = acos1(clamp1(d.y, -1.f, 1.f)) * INV_PI;
  int x = (int)(u * (float)s->env_w), y = (int)(v * (float)s->env_h);
  if (x >= (int)s->env_w) x = (int)s->env_w - 1;
  if (y >= (int)s->env_h) y = (int)s->env_h - 1;
  const float *row = s->env_cdf + (u32)y * (s->env_w + 1);
  float px = (row[x + 1] - row[x]) * (float)s->env_w;
  float py = (s->env_marg[y + 1] - s->env_marg[y]) * (float)s->env_h;
  float sn = fsqrt(fmax1(1e-6f, 1.f - d.y * d.y));
  return px * py / (2.f * PI * PI * sn);
}

INLINE int cdf_find(const float *c, int n, float x) {
  int lo = 0, hi = n;
  while (lo + 1 < hi) {
    int m = (lo + hi) >> 1;
    if (c[m] <= x) lo = m;
    else hi = m;
  }
  return lo;
}

INLINE V3 env_sample(const Scene *s, float a, float b) {
  int y = cdf_find(s->env_marg, (int)s->env_h, a);
  float ya = s->env_marg[y], yb = s->env_marg[y + 1];
  float v = ((float)y + (yb > ya ? (a - ya) / (yb - ya) : 0.5f)) / (float)s->env_h;
  const float *row = s->env_cdf + (u32)y * (s->env_w + 1);
  int x = cdf_find(row, (int)s->env_w, b);
  float xa = row[x], xb = row[x + 1];
  float u = ((float)x + (xb > xa ? (b - xa) / (xb - xa) : 0.5f)) / (float)s->env_w;
  float sn, cn, sp, cp;
  sincos_turn(v * 0.5f, &sn, &cn);
  sincos_turn(u - 0.5f, &sp, &cp);
  return v3(sp * sn, cn, cp * sn);
}

/* ---------- windows as light sources ---------- */

/* Chance of choosing each window from p; returns the sum of the weights. */
INLINE float portal_weight(const Portal *q, V3 p, u32 zone) {
  V3 to = v3(q->c[0] - p.x, q->c[1] - p.y, q->c[2] - p.z);
  float side = -(to.x * q->n[0] + to.y * q->n[1] + to.z * q->n[2]);
  if (side <= 0.02f) return 0.f;
  float d2 = dot3(to, to);
  float w = q->area * (side / fsqrt(d2) + 0.05f) / (d2 + q->area * 0.5f);
  return q->zone == zone ? w : w * 0.12f;
}

/* Density of the window strategy for a direction, summed over every window the ray passes. */
static float portal_pdf(const Scene *s, V3 p, V3 d, u32 zone, float total) {
  if (total <= 0.f) return 0.f;
  float sum = 0.f;
  for (u32 i = 0; i < s->portal_count; i++) {
    const Portal *q = &s->portals[i];
    float cosn = -(d.x * q->n[0] + d.y * q->n[1] + d.z * q->n[2]);
    if (cosn <= 1e-4f) continue;
    V3 to = v3(q->c[0] - p.x, q->c[1] - p.y, q->c[2] - p.z);
    float t = -(to.x * q->n[0] + to.y * q->n[1] + to.z * q->n[2]) / cosn;
    if (t <= 1e-3f) continue;
    V3 h = v3(d.x * t - to.x, d.y * t - to.y, d.z * t - to.z);
    if (fabs1(h.x * q->u[0] + h.y * q->u[1] + h.z * q->u[2]) > q->hu) continue;
    if (fabs1(h.x * q->v[0] + h.y * q->v[1] + h.z * q->v[2]) > q->hv) continue;
    sum += portal_weight(q, p, zone) * t * t / (cosn * q->area);
  }
  return sum / total;
}

INLINE float portal_total(const Scene *s, V3 p, u32 zone) {
  float w = 0.f;
  for (u32 i = 0; i < s->portal_count; i++) w += portal_weight(&s->portals[i], p, zone);
  return w;
}

/* How often a point in a room looks for the sky through its windows rather than anywhere. */
#define PORTAL_SHARE 0.92f

INLINE float sky_pdf(const Scene *s, V3 p, V3 d, u32 zone, float total) {
  float share = total > 0.f ? PORTAL_SHARE : 0.f;
  float r = (1.f - share) * env_pdf(s, d);
  if (share > 0.f) r += share * portal_pdf(s, p, d, zone, total);
  return r;
}

/* ---------- surfaces ---------- */

typedef struct {
  V3 p, ng, n;
  V3 base, emit;
  float rough, metal, coat, coat_rough, sheen, transl, trans, ior;
  u32 flags, zone;
} Surf;

static void fetch_surface(const Scene *s, const Hit *h, V3 o, V3 d, const Camera *cam, Surf *q) {
  const Instance *in = &s->instances[h->inst];
  const Packet *pk = &s->packets[h->prim >> 2];
  int lane = (int)(h->prim & 3u);
  const Tri *tri = &s->tris[in->tri_base + pk->id[lane]];
  const Slot *slot = &s->slots[in->mat_base + tri->slot];
  const Material *m = &s->materials[slot->material];
  const Vert *a = &s->verts[in->vert_base + tri->a], *b = &s->verts[in->vert_base + tri->b], *c = &s->verts[in->vert_base + tri->c];
  float w0 = 1.f - h->u - h->v;
  V3 e1 = v3(((float *)&pk->e1x)[lane], ((float *)&pk->e1y)[lane], ((float *)&pk->e1z)[lane]);
  V3 e2 = v3(((float *)&pk->e2x)[lane], ((float *)&pk->e2y)[lane], ((float *)&pk->e2z)[lane]);
  V3 ng = norm3(xform_normal(in->w2o, cross3(e1, e2)));
  V3 no = add3(add3(scale3(unpack_oct(a->n), w0), scale3(unpack_oct(b->n), h->u)), scale3(unpack_oct(c->n), h->v));
  V3 n = norm3(xform_normal(in->w2o, no));
  int back = dot3(ng, d) > 0.f;
  if (back) ng = scale3(ng, -1.f);
  if (dot3(n, ng) < 0.f) n = scale3(n, -1.f);

  float u = a->u * w0 + b->u * h->u + c->u * h->v;
  float v = a->v * w0 + b->v * h->u + c->v * h->v;
  float uu = (u * m->uv_cos - v * m->uv_sin) * m->uv_scale;
  float vv = (u * m->uv_sin + v * m->uv_cos) * m->uv_scale;

  q->p = mad3(o, d, h->t);
  q->base = v3(m->r, m->g, m->b);
  q->rough = m->rough;
  if (cam->flags & CAM_CLAY) {
    /* Clay look: one light grey for everything that is not glass. */
    if (!(m->flags & (MAT_GLASS | MAT_WATER))) {
      q->base = v3(0.72f, 0.71f, 0.69f);
      q->rough = 0.9f;
    }
  } else if (m->color_tex >= 0) q->base = tex_color(s, m->color_tex, uu, vv);
  if (m->detail_tex >= 0) {
    float dt[4];
    tex_detail(s, m->detail_tex, uu, vv, dt);
    if (!(cam->flags & CAM_CLAY)) q->rough = dt[2];
    float nx = (dt[0] * 2.f - 1.f) * m->relief, ny = (dt[1] * 2.f - 1.f) * m->relief;
    if (nx * nx + ny * ny > 1e-6f) {
      float du1 = b->u - a->u, dv1 = b->v - a->v, du2 = c->u - a->u, dv2 = c->v - a->v;
      float det = du1 * dv2 - du2 * dv1;
      if (fabs1(det) > 1e-12f) {
        float inv = det > 0.f ? 1.f : -1.f;
        V3 pu = scale3(sub3(scale3(e1, dv2), scale3(e2, dv1)), inv);
        V3 pv = scale3(sub3(scale3(e2, du1), scale3(e1, du2)), inv);
        V3 t0 = xform_dir(in->o2w, pu), b0 = xform_dir(in->o2w, pv);
        /* Undo the texture's rotation so that relief follows the picture. */
        V3 t = add3(scale3(t0, m->uv_cos), scale3(b0, -m->uv_sin));
        V3 bt = add3(scale3(t0, m->uv_sin), scale3(b0, m->uv_cos));
        t = norm3(sub3(t, scale3(n, dot3(t, n))));
        bt = norm3(sub3(bt, scale3(n, dot3(bt, n))));
        float nz = fsqrt(fmax1(0.04f, 1.f - nx * nx - ny * ny));
        n = norm3(add3(scale3(n, nz), add3(scale3(t, nx), scale3(bt, ny))));
      }
    }
  }
  /* Keep the shading normal on the viewer's side. */
  float nv = -dot3(n, d);
  if (nv < 0.03f) n = norm3(mad3(n, d, -(0.03f - nv)));
  q->ng = ng;
  q->n = n;
  q->metal = m->metal;
  q->coat = m->coat;
  q->coat_rough = m->coat_rough;
  q->sheen = m->sheen;
  q->transl = (m->flags & MAT_TRANSLUCENT) ? m->trans : 0.f;
  q->trans = m->trans;
  q->ior = m->ior;
  q->flags = m->flags;
  q->zone = slot->zone;
  /* Lamps shine from the front of each face only. */
  q->emit = back ? v3(0, 0, 0) : v3(m->emit_r, m->emit_g, m->emit_b);
  if ((m->flags & MAT_EMISSIVE) && m->color_tex >= 0) q->emit = mul3(q->emit, q->base);
}

/* ---------- reflection model: diffuse, sheen, translucency, GGX and clear coat ---------- */

typedef struct {
  V3 n, t, b, v; /* v in world space, towards the viewer */
  V3 diff, f0;
  float a, a2, ac, ac2, nv;
  float transl, coat, sheen;
  float p_diff, p_trans, p_spec, p_coat;
} Lobes;

INLINE float ggx_d(float a2, float nh) {
  float k = nh * nh * (a2 - 1.f) + 1.f;
  return a2 / (PI * k * k + 1e-20f);
}
INLINE float smith_l(float a2, float c) { return fsqrt(a2 + (1.f - a2) * c * c); }

INLINE void make_lobes(const Surf *q, V3 view, Lobes *l) {
  l->n = q->n;
  l->v = view;
  basis(q->n, &l->t, &l->b);
  l->nv = clamp1(dot3(q->n, view), 0.001f, 1.f);
  float r = clamp1(q->rough, 0.03f, 1.f);
  l->a = r * r;
  l->a2 = l->a * l->a;
  float rc = clamp1(q->coat_rough, 0.03f, 1.f);
  l->ac = rc * rc;
  l->ac2 = l->ac * l->ac;
  float f = sq((q->ior - 1.f) / (q->ior + 1.f));
  l->f0 = lerp3(v3(f, f, f), q->base, q->metal);
  l->diff = scale3(q->base, 1.f - q->metal);
  l->transl = q->transl;
  l->coat = q->coat;
  l->sheen = q->sheen;
  float fs = schlick(lum3(l->f0), l->nv);
  float fc = q->coat * schlick(0.04f, l->nv);
  float wd = lum3(l->diff) * (1.f - fs * (1.f - q->metal)) + q->sheen * 0.15f;
  float ws = fs;
  float under = 1.f - fc;
  float sum = fc + under * (wd + ws) + 1e-6f;
  l->p_coat = fc / sum;
  l->p_spec = under * ws / sum;
  float pd = under * wd / sum;
  l->p_trans = pd * l->transl;
  l->p_diff = pd - l->p_trans;
}

/* Reflected light for a pair of directions, times the cosine. */
static V3 eval_lobes(const Lobes *l, V3 wi, float *pdf) {
  float nl = dot3(l->n, wi);
  if (nl <= 0.f) {
    float c = -nl;
    *pdf = l->p_trans * c * INV_PI;
    return scale3(l->diff, l->transl * c * INV_PI);
  }
  V3 h = norm3(add3(l->v, wi));
  float nh = sat(dot3(l->n, h)), vh = sat(dot3(l->v, h));
  float fk = 1.f - vh;
  float f5 = sq(sq(fk)) * fk;
  V3 f = add3(l->f0, scale3(sub3(v3(1, 1, 1), l->f0), f5));
  float d = ggx_d(l->a2, nh);
  float gv = smith_l(l->a2, l->nv), gl = smith_l(l->a2, nl);
  float vis = 0.5f / (nl * gv + l->nv * gl + 1e-9f);
  V3 spec = scale3(f, d * vis);
  float p = l->p_diff * nl * INV_PI;
  p += l->p_spec * d * 0.5f / (l->nv + gv + 1e-9f);
  /* Diffuse keeps what the surface did not reflect. */
  float fd = lum3(l->f0) + (1.f - lum3(l->f0)) * sq(sq(1.f - nl)) * (1.f - nl) * (1.f - l->a * 0.5f);
  V3 diff = scale3(l->diff, INV_PI * (1.f - l->transl) * (1.f - fd * 0.9f));
  if (l->sheen > 0.f) {
    float sk = l->sheen * (0.25f * sq(sq(1.f - vh)) + 0.05f * sq(1.f - nl));
    diff = add3(diff, scale3(add3(scale3(l->diff, 0.6f), v3(0.4f, 0.4f, 0.4f)), sk));
  }
  V3 r = add3(diff, spec);
  if (l->coat > 0.f) {
    float fc = l->coat * (0.04f + 0.96f * f5);
    float dc = ggx_d(l->ac2, nh);
    float cv = smith_l(l->ac2, l->nv), cl = smith_l(l->ac2, nl);
    float visc = 0.5f / (nl * cv + l->nv * cl + 1e-9f);
    float cc = fc * dc * visc;
    r = add3(scale3(r, 1.f - fc), v3(cc, cc, cc));
    p += l->p_coat * dc * 0.5f / (l->nv + cv + 1e-9f);
  }
  *pdf = p;
  return scale3(r, nl);
}

INLINE V3 cosine_dir(const Lobes *l, float a, float b, float side) {
  float r = fsqrt(a), sn, cn;
  sincos_turn(b, &sn, &cn);
  float z = fsqrt(fmax1(0.f, 1.f - a));
  return norm3(add3(add3(scale3(l->t, r * cn), scale3(l->b, r * sn)), scale3(l->n, z * side)));
}

/* Picks a visible microfacet and mirrors the view direction in it. */
INLINE V3 ggx_dir(const Lobes *l, float alpha, float a, float b) {
  V3 v = v3(dot3(l->v, l->t), dot3(l->v, l->b), fmax1(dot3(l->v, l->n), 1e-4f));
  V3 vh = norm3(v3(alpha * v.x, alpha * v.y, v.z));
  float phi_s, phi_c;
  sincos_turn(a, &phi_s, &phi_c);
  float z = (1.f - b) * (1.f + vh.z) - vh.z;
  float sn = fsqrt(sat(1.f - z * z));
  V3 c = v3(sn * phi_c + vh.x, sn * phi_s + vh.y, z + vh.z);
  V3 h = norm3(v3(alpha * c.x, alpha * c.y, fmax1(c.z, 1e-6f)));
  V3 w = add3(add3(scale3(l->t, h.x), scale3(l->b, h.y)), scale3(l->n, h.z));
  return norm3(reflect3(l->v, w));
}

INLINE V3 sample_lobes(const Lobes *l, float pick, float a, float b) {
  if (pick < l->p_diff) return cosine_dir(l, a, b, 1.f);
  pick -= l->p_diff;
  if (pick < l->p_trans) return cosine_dir(l, a, b, -1.f);
  pick -= l->p_trans;
  if (pick < l->p_spec) return ggx_dir(l, l->a, a, b);
  return ggx_dir(l, l->ac, a, b);
}

INLINE float mis(float a, float b) {
  float x = a * a, y = b * b;
  return x + y > 0.f ? x / (x + y) : 0.f;
}

INLINE V3 lift(V3 p, V3 ng, V3 dir) {
  float m = fmax1(fabs1(p.x), fmax1(fabs1(p.y), fabs1(p.z)));
  float e = 2e-4f + m * 3e-6f;
  return mad3(p, ng, dot3(ng, dir) >= 0.f ? e : -e);
}

/* ---------- lamps ---------- */

#define ZONE_SHARE 0.85f

INLINE float lamp_area_pdf(const Scene *s, float lum, u32 lamp_zone, u32 zone) {
  float own = zone < s->zone_count ? s->zones[zone].light_power : 0.f;
  float share = own > 0.f ? ZONE_SHARE : 0.f;
  float p = (1.f - share) * lum / fmax1(s->light_power, 1e-20f);
  if (share > 0.f && lamp_zone == zone) p += share * lum / own;
  return p;
}

typedef struct { V3 dir, rad; float dist, pdf, w; } LampPick;

/* Takes a few lamps at random and keeps the one that matters most here. */
static int pick_lamp(const Scene *s, const Surf *q, const Lobes *l, Rng *r, int tries, LampPick *out) {
  float total = 0.f, best = 0.f;
  /* On a rough surface the angle alone says enough about how much a lamp matters. */
  int rough = l->a > 0.16f && l->coat <= 0.f;
  const Zone *z = q->zone < s->zone_count ? &s->zones[q->zone] : 0;
  float share = z && z->light_power > 0.f ? ZONE_SHARE : 0.f;
  for (int k = 0; k < tries; k++) {
    float a = rand1(r), b = rand1(r), c, d;
    u32 i;
    if (a < share) {
      float x = a / share * (float)z->light_count;
      u32 j = (u32)x;
      if (j >= z->light_count) j = z->light_count - 1;
      const Light *g = &s->lights[z->light_first + j];
      i = z->light_first + (x - (float)j < g->prob ? j : g->alias);
    } else {
      float x = (a - share) / (1.f - share) * (float)s->light_count;
      u32 j = (u32)x;
      if (j >= s->light_count) j = s->light_count - 1;
      i = x - (float)j < s->lights[j].gprob ? j : s->lights[j].galias;
    }
    const Light *g = &s->lights[i];
    c = b;
    d = rand1(r);
    float su = fsqrt(c);
    float b1 = 1.f - su, b2 = d * su;
    V3 x = v3(g->v0[0] + g->e1[0] * b1 + g->e2[0] * b2, g->v0[1] + g->e1[1] * b1 + g->e2[1] * b2, g->v0[2] + g->e1[2] * b1 + g->e2[2] * b2);
    V3 to = sub3(x, q->p);
    float d2 = dot3(to, to);
    if (d2 < 1e-8f) continue;
    float dist = fsqrt(d2);
    V3 w = scale3(to, 1.f / dist);
    V3 ln = norm3(cross3(v3(g->e1[0], g->e1[1], g->e1[2]), v3(g->e2[0], g->e2[1], g->e2[2])));
    float cl = -dot3(ln, w);
    if (cl <= 1e-4f) continue;
    V3 rad = v3(g->rad[0], g->rad[1], g->rad[2]);
    float lm = lum3(rad);
    float pdf = lamp_area_pdf(s, lm, g->zone, q->zone) * d2 / cl;
    float target;
    if (rough) {
      float nl = dot3(l->n, w);
      target = (nl > 0.f ? nl : -nl * l->transl) * lm;
    } else {
      float pb;
      target = lum3(eval_lobes(l, w, &pb)) * lm;
    }
    if (target <= 0.f || pdf <= 0.f) continue;
    float wt = target / pdf;
    total += wt;
    if (rand1(r) * total < wt) {
      out->dir = w; out->rad = rad; out->dist = dist; out->pdf = pdf;
      best = target;
    }
  }
  if (best <= 0.f) return 0;
  out->w = total / ((float)tries * best);
  return 1;
}

/* ---------- light carried back along a path ---------- */

typedef struct {
  V3 albedo, normal;
  float depth;
  int done;
} Aov;

INLINE V3 cap(V3 c, float limit) {
  float m = max3(c);
  return m > limit ? scale3(c, limit / m) : c;
}

static V3 direct_light(const Scene *s, const Surf *q, const Lobes *l, Rng *r, int depth) {
  V3 sum = v3(0, 0, 0);
  /* Sun. */
  if (s->sun_e.x + s->sun_e.y + s->sun_e.z > 0.f) {
    float a, b, sn, cn;
    rand2(r, &a, &b);
    float cz = 1.f - a * (1.f - s->sun_cos);
    float sz = fsqrt(fmax1(0.f, 1.f - cz * cz));
    sincos_turn(b, &sn, &cn);
    V3 t, u;
    basis(s->sun_dir, &t, &u);
    V3 w = norm3(add3(add3(scale3(t, sz * cn), scale3(u, sz * sn)), scale3(s->sun_dir, cz)));
    float pb;
    V3 f = eval_lobes(l, w, &pb);
    if (max3(f) > 1e-6f && (dot3(q->ng, w) > 0.f || l->transl > 0.f)) {
      V3 vis = trace_shadow(s, lift(q->p, q->ng, w), w, SUN_REACH);
      sum = add3(sum, mul3(mul3(f, vis), s->sun_e));
    }
  }
  /* Sky, straight or through a window. */
  if (s->env_sum > 0.f) {
    float a, b;
    rand2(r, &a, &b);
    float pick = rand1(r);
    float total = q->zone ? portal_total(s, q->p, q->zone) : 0.f;
    V3 w;
    int ok = 1;
    if (total > 0.f && pick < PORTAL_SHARE) {
      float x = pick / PORTAL_SHARE * total;
      const Portal *g = 0;
      for (u32 i = 0; i < s->portal_count; i++) {
        float k = portal_weight(&s->portals[i], q->p, q->zone);
        if (k <= 0.f) continue;
        g = &s->portals[i];
        x -= k;
        if (x <= 0.f) break;
      }
      if (g) {
        float cu = (a * 2.f - 1.f) * g->hu, cv = (b * 2.f - 1.f) * g->hv;
        V3 to = v3(g->c[0] + g->u[0] * cu + g->v[0] * cv - q->p.x, g->c[1] + g->u[1] * cu + g->v[1] * cv - q->p.y, g->c[2] + g->u[2] * cu + g->v[2] * cv - q->p.z);
        w = norm3(to);
      } else ok = 0;
    } else w = env_sample(s, a, b);
    if (ok) {
      float pb;
      V3 f = eval_lobes(l, w, &pb);
      if (max3(f) > 1e-6f && (dot3(q->ng, w) > 0.f || l->transl > 0.f)) {
        float ps = sky_pdf(s, q->p, w, q->zone, total);
        if (ps > 0.f) {
          V3 vis = trace_shadow(s, lift(q->p, q->ng, w), w, INF);
          if (max3(vis) > 0.f) sum = add3(sum, scale3(mul3(mul3(f, vis), env_lookup(s, w)), mis(ps, pb) / ps));
        }
      }
    }
  }
  /* Lamps. */
  if (s->light_count) {
    LampPick g;
    if (pick_lamp(s, q, l, r, depth == 0 ? 8 : 4, &g) && (dot3(q->ng, g.dir) > 0.f || l->transl > 0.f)) {
      float pb;
      V3 f = eval_lobes(l, g.dir, &pb);
      V3 vis = trace_shadow(s, lift(q->p, q->ng, g.dir), g.dir, g.dist * 0.999f - 2e-4f);
      sum = add3(sum, scale3(mul3(mul3(f, vis), g.rad), g.w * mis(g.pdf, pb)));
    }
  }
  return sum;
}

/* Light arriving at o from direction d. */
static V3 radiance(const Scene *s, const Camera *cam, V3 o, V3 d, Rng *r, Aov *aov, float *first) {
  V3 sum = v3(0, 0, 0), thr = v3(1, 1, 1);
  float pdf = 0.f;     /* density of the last sampled direction, 0 for a mirror */
  V3 from = o;         /* last surface that scattered light */
  u32 zone = 0;
  float window_total = 0.f;
  int depth = 0, passes = 0, wet = 0;
  float tmin = 0.f;
  /* The first pane in front of the camera is followed both ways, because either side can be far brighter than the other. */
  int split = 0;
  V3 ro = o, rd = d, rthr = v3(0, 0, 0);
follow:
  for (;;) {
    Hit h;
    float limit = depth == 0 ? INF : cam->clamp;
    if (!trace(s, o, d, tmin, INF, &h)) {
      if (depth == 0 && (cam->flags & CAM_NO_SKY)) break;
      V3 e = s->env_sum > 0.f ? env_lookup(s, d) : v3(0, 0, 0);
      if (pdf <= 0.f && dot3(d, s->sun_dir) > s->sun_cos) {
        float solid = 2.f * PI * (1.f - s->sun_cos);
        e = add3(e, cap(scale3(s->sun_e, 1.f / solid), 2000.f));
      }
      float w = pdf > 0.f ? mis(pdf, sky_pdf(s, from, d, zone, window_total)) : 1.f;
      sum = add3(sum, cap(scale3(mul3(thr, e), w), depth == 0 ? INF : limit));
      if (aov && !aov->done) {
        aov->albedo = v3(fmin1(1.f, thr.x), fmin1(1.f, thr.y), fmin1(1.f, thr.z));
        aov->normal = v3(0, 0, 0);
        aov->done = 1;
      }
      break;
    }
    Surf q;
    fetch_surface(s, &h, o, d, cam, &q);
    if (first && *first < 0.f) *first = h.t;
    if (wet) {
      /* Water takes out red first. */
      thr = mul3(thr, v3(exp1(-0.45f * h.t), exp1(-0.09f * h.t), exp1(-0.06f * h.t)));
    }

    if (q.flags & MAT_GLASS) {
      /* A clear pane does not bend light, it only reflects a little and tints the rest. */
      float f = schlick(0.04f, fabs1(dot3(q.n, d)));
      if (++passes > 24) break;
      if (depth == 0) {
        if (!split) {
          /* Both faces of the pane at once. */
          f = fmin1(0.98f, 2.f * f / (1.f + f));
          split = 1;
          rd = norm3(reflect3(scale3(d, -1.f), q.n));
          ro = lift(q.p, q.ng, rd);
          rthr = scale3(thr, f);
        } else f = 0.f;
      } else if (rand1(r) < f) {
        d = norm3(reflect3(scale3(d, -1.f), q.n));
        o = lift(q.p, q.ng, d);
        pdf = 0.f;
        from = q.p;
        if (++depth > (int)cam->max_depth) break;
        continue;
      }
      thr = mul3(thr, v3(q.base.x, q.base.y, q.base.z));
      if (split && depth == 0) thr = scale3(thr, 1.f - f);
      if (q.rough > 0.25f) {
        /* Frosted: spread the light a little. */
        float a, b;
        rand2(r, &a, &b);
        Lobes l;
        Surf g = q;
        g.n = scale3(d, 1.f);
        make_lobes(&g, d, &l);
        d = ggx_dir(&l, q.rough * q.rough * 0.5f, a, b);
        pdf = 0.f;
      }
      o = lift(q.p, q.ng, d);
      continue;
    }
    if (q.flags & MAT_WATER) {
      if (++passes > 24) break;
      float c = fabs1(dot3(q.n, d));
      float eta = wet ? 1.33f : 1.f / 1.33f;
      float k = 1.f - eta * eta * (1.f - c * c);
      float f = k <= 0.f ? 1.f : schlick(0.02f, wet ? fsqrt(k) : c);
      if (rand1(r) < f) d = norm3(reflect3(scale3(d, -1.f), q.n));
      else {
        d = norm3(add3(scale3(d, eta), scale3(q.n, eta * c - fsqrt(k))));
        wet = !wet;
      }
      o = lift(q.p, q.ng, d);
      pdf = 0.f;
      from = q.p;
      if (++depth > (int)cam->max_depth) break;
      continue;
    }

    if ((q.flags & MAT_EMISSIVE) && !(depth == 0 && (cam->flags & CAM_NO_LAMPS))) {
      float w = 1.f;
      if (pdf > 0.f && s->light_count) {
        float lm = lum3(q.emit);
        float cl = fabs1(dot3(q.ng, d));
        float dist = len3(sub3(q.p, from));
        w = mis(pdf, lamp_area_pdf(s, lm, q.zone, zone) * dist * dist / fmax1(cl, 1e-4f));
      }
      sum = add3(sum, cap(scale3(mul3(thr, q.emit), w), depth == 0 ? INF : limit));
    }

    V3 view = scale3(d, -1.f);
    Lobes l;
    make_lobes(&q, view, &l);
    if (aov && !aov->done) {
      int mirror = q.metal > 0.5f && q.rough < 0.12f;
      if (!mirror) {
        V3 al = add3(l.diff, scale3(l.f0, q.metal));
        if (q.flags & MAT_EMISSIVE) al = v3(1, 1, 1);
        aov->albedo = mul3(thr, v3(fmin1(1.f, al.x), fmin1(1.f, al.y), fmin1(1.f, al.z)));
        aov->normal = q.n;
        aov->done = 1;
      }
    }
    if (depth >= (int)cam->max_depth) break;
    V3 dl = direct_light(s, &q, &l, r, depth);
    sum = add3(sum, cap(mul3(thr, dl), depth == 0 ? 60.f : limit));

    float a, b;
    rand2(r, &a, &b);
    float pick = rand1(r);
    V3 wi = sample_lobes(&l, pick, a, b);
    float p;
    V3 f = eval_lobes(&l, wi, &p);
    /* Bent normals must not send light through the surface. */
    if (p <= 1e-9f || (dot3(q.ng, wi) <= 0.f && dot3(l.n, wi) > 0.f)) break;
    thr = scale3(mul3(thr, f), 1.f / p);
    if (depth >= 1) {
      float live = fmin1(0.95f, max3(thr) * 1.2f);
      if (rand1(r) >= live) break;
      thr = scale3(thr, 1.f / live);
    }
    o = lift(q.p, q.ng, wi);
    d = wi;
    pdf = p;
    from = q.p;
    zone = q.zone;
    window_total = zone ? portal_total(s, from, zone) : 0.f;
    depth++;
  }
  if (split == 1 && max3(rthr) > 0.f) {
    split = 2;
    o = ro; d = rd; thr = rthr;
    pdf = 0.f; from = ro; wet = 0; passes = 0;
    depth = 1;
    goto follow;
  }
  return sum;
}

#endif
