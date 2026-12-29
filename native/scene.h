/*
 * Turns a packed scene (see src/render/pack.ts) into trees and light tables.
 *
 * Layout of the block handed over, all offsets in bytes from its start:
 *   u32 header[48]
 *     0 magic 'HDS1'     1 geometry count   2 geometry table    (u32 vertFirst, vertCount, triFirst, triCount)
 *     3 vertex count     4 positions (f32 x 3)   5 vertex attributes (Vert)
 *     6 triangle count   7 triangles (Tri, vertex numbers relative to their geometry)
 *     8 instance count   9 instance table (f32 o2w[12], u32 geometry, matBase, flags, entity)
 *    10 slot count      11 slots (Slot)
 *    12 material count  13 materials
 *    14 texture count   15 texture table
 *    16 portal count    17 portals
 *    18 zone count
 *    19 sky width       20 sky height       21 sky texels (f32 x 3)
 *    24..26 sun direction  27..29 sun irradiance  30 cosine of the sun's half angle
 */
#ifndef SCENE_H
#define SCENE_H

/* The hills around are scenery. If they shaded the house, one among hills would have no golden evening. */
#define SUN_REACH 80.f
#include "bvh.h"
#include "shade.h"

typedef struct { u8 *base; u64 at, size; int full; } Arena;

static void *take(Arena *a, u64 bytes) {
  a->at = (a->at + 63u) & ~63ull;
  if (a->at + bytes > a->size) { a->full = 1; return 0; }
  void *p = a->base + a->at;
  a->at += bytes;
  return p;
}

typedef struct {
  const float *pos;
  const Tri *tris;
  Packet *packets;
  u32 packet_count;
} LeafMaker;

static u32 make_packet(void *user, const u32 *prims, u32 count) {
  LeafMaker *m = (LeafMaker *)user;
  Packet *p = &m->packets[m->packet_count];
  float *f = (float *)p;
  for (int i = 0; i < 36; i++) f[i] = 0.f;
  for (int i = 0; i < 4; i++) p->id[i] = EMPTY;
  for (u32 i = 0; i < count && i < 4; i++) {
    const Tri *t = &m->tris[prims[i]];
    const float *a = m->pos + 3 * t->a, *b = m->pos + 3 * t->b, *c = m->pos + 3 * t->c;
    for (int k = 0; k < 3; k++) {
      f[4 * k + i] = a[k];
      f[12 + 4 * k + i] = b[k] - a[k];
      f[24 + 4 * k + i] = c[k] - a[k];
    }
    p->id[i] = prims[i];
  }
  return m->packet_count++;
}

static u32 make_instance_leaf(void *user, const u32 *prims, u32 count) {
  (void)user; (void)count;
  return prims[0];
}

static void invert_affine(const float *m, float *o) {
  float a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  float A = e * i - f * h, B = f * g - d * i, C = d * h - e * g;
  float det = a * A + b * B + c * C;
  float k = fabs1(det) > 1e-20f ? 1.f / det : 0.f;
  o[0] = A * k; o[1] = (c * h - b * i) * k; o[2] = (b * f - c * e) * k;
  o[4] = B * k; o[5] = (a * i - c * g) * k; o[6] = (c * d - a * f) * k;
  o[8] = C * k; o[9] = (b * g - a * h) * k; o[10] = (a * e - b * d) * k;
  o[3] = -(o[0] * m[3] + o[1] * m[7] + o[2] * m[11]);
  o[7] = -(o[4] * m[3] + o[5] * m[7] + o[6] * m[11]);
  o[11] = -(o[8] * m[3] + o[9] * m[7] + o[10] * m[11]);
}

/* Alias table over weights: constant-time choice in proportion to power. */
static void build_alias(const float *w, u32 n, float total, u32 *work, float *prob, u32 *alias) {
  if (!n) return;
  u32 small = 0, large = n;
  float k = (float)n / fmax1(total, 1e-30f);
  for (u32 i = 0; i < n; i++) {
    prob[i] = w[i] * k;
    alias[i] = i;
    if (prob[i] < 1.f) work[small++] = i;
    else work[--large] = i;
  }
  while (small > 0 && large < n) {
    u32 a = work[--small], b = work[large];
    alias[a] = b;
    prob[b] -= 1.f - prob[a];
    if (prob[b] < 1.f) { large++; work[small++] = b; }
  }
  while (small > 0) prob[work[--small]] = 1.f;
  while (large < n) prob[work[large++]] = 1.f;
}

/* Sun, and the tables to pick directions in the sky from. Can be called again when only the sky in the block has changed. */
static void read_sky(Scene *s, const u8 *block) {
  const float *hf = (const float *)block;
  s->sun_dir = v3(hf[24], hf[25], hf[26]);
  s->sun_e = v3(hf[27], hf[28], hf[29]);
  s->sun_cos = hf[30];
  u32 w = s->env_w, h = s->env_h;
  float total = 0.f;
  for (u32 y = 0; y < h; y++) {
    float sn, cn;
    sincos_turn(((float)y + 0.5f) / (float)h * 0.5f, &sn, &cn);
    float *row = s->env_cdf + (u64)y * (w + 1);
    float sum = 0.f;
    row[0] = 0.f;
    for (u32 x = 0; x < w; x++) {
      const float *p = s->env + 3 * ((u64)y * w + x);
      sum += (p[0] * 0.2126f + p[1] * 0.7152f + p[2] * 0.0722f + 1e-6f) * sn;
      row[x + 1] = sum;
    }
    for (u32 x = 1; x <= w; x++) row[x] /= sum;
    row[w] = 1.f;
    s->env_marg[y] = total;
    total += sum;
  }
  for (u32 y = 0; y < h; y++) s->env_marg[y] /= total;
  s->env_marg[h] = 1.f;
  s->env_sum = total;
}

/* Returns 1 on success, 0 when the memory given was too small. */
static int build_scene(Scene *s, u8 *block, u8 *texels, Arena *mem, Arena *tmp) {
  const u32 *hd = (const u32 *)block;
  u32 geoms = hd[1];
  const u32 *gt = (const u32 *)(block + hd[2]);
  const float *pos = (const float *)(block + hd[4]);
  s->verts = (Vert *)(block + hd[5]);
  s->tris = (Tri *)(block + hd[7]);
  s->slots = (Slot *)(block + hd[11]);
  s->materials = (Material *)(block + hd[13]);
  s->textures = (Texture *)(block + hd[15]);
  s->texels = texels;
  s->portal_count = hd[16];
  s->portals = (Portal *)(block + hd[17]);
  s->zone_count = hd[18];
  s->env_w = hd[19];
  s->env_h = hd[20];
  s->env = (float *)(block + hd[21]);
  u32 tri_total = hd[6], inst_total = hd[8];

  s->instances = (Instance *)take(mem, (u64)(inst_total + 1) * sizeof(Instance));
  s->nodes = (Node *)take(mem, (u64)(tri_total + inst_total * 2 + geoms * 2 + 8) * sizeof(Node) * 3 / 5 + 4096);
  /* Packets go last because their number is only known at the end; the unused tail is handed back. */
  s->packets = (Packet *)take(mem, (u64)(tri_total + geoms) * sizeof(Packet));
  Box *gbox = (Box *)take(tmp, (u64)geoms * sizeof(Box));
  u32 *gnode = (u32 *)take(tmp, (u64)geoms * 4), *gpack = (u32 *)take(tmp, (u64)geoms * 4);
  if (mem->full || tmp->full) return 0;

  u32 node_at = 0;
  LeafMaker lm = {0, 0, s->packets, 0};
  u64 mark = tmp->at;
  for (u32 g = 0; g < geoms; g++) {
    const u32 *t = gt + 4 * g;
    tmp->at = mark;
    u32 n = t[3];
    Box *boxes = (Box *)take(tmp, (u64)(n + 1) * sizeof(Box));
    u32 *order = (u32 *)take(tmp, (u64)(n + 1) * 4);
    if (tmp->full) return 0;
    const float *gp = pos + 3 * (u64)t[0];
    const Tri *tr = s->tris + t[2];
    Range all;
    all.first = 0;
    all.count = n;
    box_empty(&all.box);
    for (u32 i = 0; i < n; i++) {
      box_empty(&boxes[i]);
      const u32 ids[3] = {tr[i].a, tr[i].b, tr[i].c};
      for (int c = 0; c < 3; c++) for (int k = 0; k < 3; k++) {
        float x = gp[3 * (u64)ids[c] + k];
        boxes[i].lo[k] = fmin1(boxes[i].lo[k], x);
        boxes[i].hi[k] = fmax1(boxes[i].hi[k], x);
      }
      for (int k = 0; k < 3; k++) if (boxes[i].hi[k] - boxes[i].lo[k] < 2e-5f) { boxes[i].lo[k] -= 1e-5f; boxes[i].hi[k] += 1e-5f; }
      order[i] = i;
      box_grow(&all.box, &boxes[i]);
    }
    gbox[g] = all.box;
    gnode[g] = node_at;
    gpack[g] = lm.packet_count;
    lm.pos = gp;
    lm.tris = tr;
    LeafMaker local = {gp, tr, s->packets + lm.packet_count, 0};
    Builder b = {boxes, order, s->nodes + node_at, 0, 4, make_packet, &local};
    if (n) build_node(&b, &all, 0);
    else {
      b.node_count = 1;
      Node *e = &b.nodes[0];
      for (int i = 0; i < 4; i++) e->child[i] = EMPTY;
      float *f = (float *)e;
      for (int i = 0; i < 24; i++) f[i] = ((i >> 2) & 1) ? -INF : INF;
    }
    node_at += b.node_count;
    lm.packet_count += local.packet_count;
  }
  s->packet_count = lm.packet_count;
  if (!mem->full) mem->at = (u64)((u8 *)(s->packets + s->packet_count) - mem->base);

  /* Placed copies. */
  const u8 *it = block + hd[9];
  tmp->at = mark;
  Box *ibox = (Box *)take(tmp, (u64)(inst_total + 1) * sizeof(Box));
  u32 *iorder = (u32 *)take(tmp, (u64)(inst_total + 1) * 4);
  if (tmp->full) return 0;
  Range all;
  all.first = 0;
  all.count = 0;
  box_empty(&all.box);
  u32 live = 0;
  for (u32 i = 0; i < inst_total; i++) {
    const float *m = (const float *)(it + 64 * (u64)i);
    const u32 *u = (const u32 *)m;
    u32 g = u[12];
    Instance *q = &s->instances[i];
    for (int k = 0; k < 12; k++) q->o2w[k] = m[k];
    invert_affine(q->o2w, q->w2o);
    q->node_base = gnode[g];
    q->packet_base = gpack[g];
    q->tri_base = gt[4 * g + 2];
    q->vert_base = gt[4 * g];
    q->mat_base = u[13];
    q->flags = u[14];
    q->entity = u[15];
    q->pad = 0;
    if (!gt[4 * g + 3]) continue;
    Box w;
    box_empty(&w);
    for (int c = 0; c < 8; c++) {
      V3 p = v3(c & 1 ? gbox[g].hi[0] : gbox[g].lo[0], c & 2 ? gbox[g].hi[1] : gbox[g].lo[1], c & 4 ? gbox[g].hi[2] : gbox[g].lo[2]);
      p = xform_point(q->o2w, p);
      float x[3] = {p.x, p.y, p.z};
      for (int k = 0; k < 3; k++) { w.lo[k] = fmin1(w.lo[k], x[k] - 1e-5f); w.hi[k] = fmax1(w.hi[k], x[k] + 1e-5f); }
    }
    ibox[i] = w;
    iorder[live++] = i;
    box_grow(&all.box, &w);
  }
  s->instance_count = inst_total;
  all.count = live;
  s->tlas_root = node_at;
  {
    /* The top tree's own nodes are numbered from the start of the array. */
    Builder b = {ibox, iorder, s->nodes, node_at, 1, make_instance_leaf, 0};
    if (live) build_node(&b, &all, 0);
    else {
      Node *e = &s->nodes[node_at];
      for (int i = 0; i < 4; i++) e->child[i] = EMPTY;
      float *f = (float *)e;
      for (int i = 0; i < 24; i++) f[i] = ((i >> 2) & 1) ? -INF : INF;
      b.node_count++;
    }
    s->node_count = b.node_count;
  }

  s->env_cdf = (float *)take(mem, (u64)(s->env_w + 1) * s->env_h * 4);
  s->env_marg = (float *)take(mem, (u64)(s->env_h + 1) * 4);
  if (mem->full) return 0;
  read_sky(s, block);

  /* Lamps: every triangle with a glowing material, sorted by room. */
  s->zones = (Zone *)take(mem, (u64)(s->zone_count + 1) * sizeof(Zone));
  if (mem->full) return 0;
  for (u32 z = 0; z < s->zone_count; z++) { Zone e = {0, 0, 0.f, 0}; s->zones[z] = e; }
  u32 count = 0;
  for (int round = 0; round < 2; round++) {
    if (round == 1) {
      s->lights = (Light *)take(mem, (u64)(count + 1) * sizeof(Light));
      if (mem->full) return 0;
      u32 at = 0;
      for (u32 z = 0; z < s->zone_count; z++) { s->zones[z].light_first = at; at += s->zones[z].light_count; s->zones[z].light_count = 0; }
    }
    for (u32 i = 0; i < inst_total; i++) {
      const Instance *q = &s->instances[i];
      const u32 *u = (const u32 *)(it + 64 * (u64)i);
      u32 g = u[12];
      u32 n = gt[4 * g + 3];
      if (u[14] & 4u) for (u32 t = 0; t < n; t++) {
        const Tri *tr = &s->tris[q->tri_base + t];
        const Slot *sl = &s->slots[q->mat_base + tr->slot];
        const Material *m = &s->materials[sl->material];
        if (!(m->flags & MAT_EMISSIVE) || m->color_tex >= 0) continue;
        const float *gp = pos + 3 * (u64)q->vert_base;
        V3 a = xform_point(q->o2w, v3(gp[3 * tr->a], gp[3 * tr->a + 1], gp[3 * tr->a + 2]));
        V3 b = xform_point(q->o2w, v3(gp[3 * tr->b], gp[3 * tr->b + 1], gp[3 * tr->b + 2]));
        V3 c = xform_point(q->o2w, v3(gp[3 * tr->c], gp[3 * tr->c + 1], gp[3 * tr->c + 2]));
        V3 e1 = sub3(b, a), e2 = sub3(c, a);
        float area = 0.5f * len3(cross3(e1, e2));
        if (area < 1e-9f) continue;
        Zone *z = &s->zones[sl->zone < s->zone_count ? sl->zone : 0];
        if (round == 0) { z->light_count++; count++; continue; }
        Light *l = &s->lights[z->light_first + z->light_count++];
        l->v0[0] = a.x; l->v0[1] = a.y; l->v0[2] = a.z; l->area = area;
        l->e1[0] = e1.x; l->e1[1] = e1.y; l->e1[2] = e1.z;
        l->e2[0] = e2.x; l->e2[1] = e2.y; l->e2[2] = e2.z;
        l->rad[0] = m->emit_r; l->rad[1] = m->emit_g; l->rad[2] = m->emit_b;
        l->zone = sl->zone;
      }
    }
  }
  s->light_count = count;
  s->light_power = 0.f;
  if (count) {
    tmp->at = mark;
    float *w = (float *)take(tmp, (u64)count * 4), *prob = (float *)take(tmp, (u64)count * 4);
    u32 *alias = (u32 *)take(tmp, (u64)count * 4), *work = (u32 *)take(tmp, (u64)count * 4);
    if (tmp->full) return 0;
    for (u32 i = 0; i < count; i++) {
      const Light *l = &s->lights[i];
      w[i] = lum3(v3(l->rad[0], l->rad[1], l->rad[2])) * l->area;
      s->light_power += w[i];
    }
    build_alias(w, count, s->light_power, work, prob, alias);
    for (u32 i = 0; i < count; i++) { s->lights[i].gprob = prob[i]; s->lights[i].galias = alias[i]; }
    for (u32 z = 0; z < s->zone_count; z++) {
      Zone *q = &s->zones[z];
      float sum = 0.f;
      for (u32 i = 0; i < q->light_count; i++) sum += w[q->light_first + i];
      q->light_power = sum;
      build_alias(w + q->light_first, q->light_count, sum, work, prob, alias);
      for (u32 i = 0; i < q->light_count; i++) { s->lights[q->light_first + i].prob = prob[i]; s->lights[q->light_first + i].alias = alias[i]; }
    }
  }
  return 1;
}

/* ---------- pictures ---------- */

INLINE void camera_ray(const Camera *c, float px, float py, float la, float lb, V3 *o, V3 *d) {
  float x = (px / (float)c->width * 2.f - 1.f + c->shift_x);
  float y = (1.f - py / (float)c->height * 2.f + c->shift_y);
  if (c->mode == 2) {
    float sp, cp, st, ct;
    sincos_turn(x * 0.5f, &sp, &cp);
    sincos_turn(y * 0.25f, &st, &ct);
    *o = c->pos;
    *d = norm3(add3(add3(scale3(c->fwd, cp * ct), scale3(c->right, sp * ct)), v3(0, st, 0)));
    return;
  }
  if (c->mode == 1) {
    *o = add3(add3(c->pos, scale3(c->right, x * c->tan_x)), scale3(c->up, y * c->tan_y));
    *d = c->fwd;
    return;
  }
  V3 dir = add3(add3(c->fwd, scale3(c->right, x * c->tan_x)), scale3(c->up, y * c->tan_y));
  *o = c->pos;
  if (c->aperture > 0.f) {
    float r = fsqrt(la) * c->aperture * 0.5f, sn, cn;
    sincos_turn(lb, &sn, &cn);
    V3 f = add3(c->pos, scale3(dir, c->focus));
    *o = add3(c->pos, add3(scale3(c->right, r * cn), scale3(c->up, r * sn)));
    dir = sub3(f, *o);
  }
  *d = norm3(dir);
}

/* Adds samples to a tile. `sum` holds rgb and squared brightness, `extra` albedo, normal and depth (8 floats). */
static void render_tile(const Scene *s, const Camera *c, u32 x0, u32 y0, u32 x1, u32 y1, u32 first, u32 count, u32 seed, float *sum, float *extra) {
  for (u32 y = y0; y < y1; y++) for (u32 x = x0; x < x1; x++) {
    u64 i = (u64)y * c->width + x;
    float *q = sum + 4 * i, *e = extra ? extra + 8 * i : 0;
    u32 px = hash_combine(hash_combine(x + 1, y + 1), seed);
    for (u32 k = 0; k < count; k++) {
      Rng r = {px, first + k, 0};
      float a, b, la, lb;
      rand2(&r, &a, &b);
      rand2(&r, &la, &lb);
      /* Tent filter a little over a pixel wide. */
      float fx = a < 0.5f ? fsqrt(2.f * a) - 1.f : 1.f - fsqrt(2.f - 2.f * a);
      float fy = b < 0.5f ? fsqrt(2.f * b) - 1.f : 1.f - fsqrt(2.f - 2.f * b);
      V3 o, d;
      camera_ray(c, (float)x + 0.5f + fx * 0.75f, (float)y + 0.5f + fy * 0.75f, la, lb, &o, &d);
      Aov aov = {{0, 0, 0}, {0, 0, 0}, 0, 0};
      float t = -1.f;
      V3 l = radiance(s, c, o, d, &r, &aov, &t);
      if (!(l.x + l.y + l.z < 1e20f)) l = v3(0, 0, 0);
      float m = lum3(l);
      q[0] += l.x; q[1] += l.y; q[2] += l.z; q[3] += m * m;
      if (e) {
        e[0] += aov.albedo.x; e[1] += aov.albedo.y; e[2] += aov.albedo.z;
        e[3] += t > 0.f ? t : 0.f;
        e[4] += aov.normal.x; e[5] += aov.normal.y; e[6] += aov.normal.z;
        e[7] += t > 0.f ? 1.f : 0.f;
      }
    }
  }
}

INLINE void probe_add(float *out, V3 l, V3 d, float k) {
  float y[4] = {0.282095f * k, 0.488603f * d.x * k, 0.488603f * d.y * k, 0.488603f * d.z * k};
  for (int i = 0; i < 4; i++) { out[i * 3] += l.x * y[i]; out[i * 3 + 1] += l.y * y[i]; out[i * 3 + 2] += l.z * y[i]; }
}

/*
 * Light arriving at a point from all round, as four spherical harmonic terms per colour, then the share of
 * rays that hit a back face and the distance of the nearest surface. The sun itself is left out.
 * Lamps and windows are sampled on their own, because a ray sent anywhere seldom finds them.
 */
static void bake_probe(const Scene *s, const Camera *cam, V3 p, u32 zone, u32 rays, u32 seed, float *out) {
  for (int k = 0; k < 16; k++) out[k] = 0.f;
  float inside = 0.f, near = INF;
  float windows = zone ? portal_total(s, p, zone) : 0.f;
  Camera c = *cam;
  c.flags |= CAM_NO_LAMPS | (windows > 0.f ? CAM_NO_SKY : 0u);
  for (u32 i = 0; i < rays; i++) {
    Rng r = {hash_combine(seed, 77u), i, 0};
    float a, b, sn, cn;
    rand2(&r, &a, &b);
    float z = 1.f - 2.f * a, q = fsqrt(fmax1(0.f, 1.f - z * z));
    sincos_turn(b, &sn, &cn);
    V3 d = v3(q * cn, z, q * sn);
    Hit h;
    if (trace(s, p, d, 0.f, INF, &h)) {
      const Instance *in = &s->instances[h.inst];
      const Packet *pk = &s->packets[h.prim >> 2];
      int lane = (int)(h.prim & 3u);
      V3 e1 = v3(((float *)&pk->e1x)[lane], ((float *)&pk->e1y)[lane], ((float *)&pk->e1z)[lane]);
      V3 e2 = v3(((float *)&pk->e2x)[lane], ((float *)&pk->e2y)[lane], ((float *)&pk->e2z)[lane]);
      if (dot3(xform_normal(in->w2o, cross3(e1, e2)), d) > 0.f) inside += 1.f;
      near = fmin1(near, h.t);
    }
    V3 l = radiance(s, &c, p, d, &r, 0, 0);
    if (l.x + l.y + l.z < 1e20f) probe_add(out, cap(l, c.clamp), d, 4.f * PI / (float)rays);
  }
  u32 n = rays / 2 + 1;
  if (windows > 0.f) for (u32 i = 0; i < n; i++) {
    Rng r = {hash_combine(seed, 313u), i, 0};
    float a, b;
    rand2(&r, &a, &b);
    float x = rand1(&r) * windows;
    const Portal *g = 0;
    for (u32 k = 0; k < s->portal_count; k++) {
      float w = portal_weight(&s->portals[k], p, zone);
      if (w <= 0.f) continue;
      g = &s->portals[k];
      x -= w;
      if (x <= 0.f) break;
    }
    if (!g) break;
    float cu = (a * 2.f - 1.f) * g->hu, cv = (b * 2.f - 1.f) * g->hv;
    V3 d = norm3(v3(g->c[0] + g->u[0] * cu + g->v[0] * cv - p.x, g->c[1] + g->u[1] * cu + g->v[1] * cv - p.y, g->c[2] + g->u[2] * cu + g->v[2] * cv - p.z));
    float pdf = portal_pdf(s, p, d, zone, windows);
    if (pdf <= 1e-6f) continue;
    V3 vis = trace_shadow(s, p, d, INF);
    if (max3(vis) > 0.f) probe_add(out, mul3(vis, env_lookup(s, d)), d, 1.f / (pdf * (float)n));
  }
  if (s->light_count) for (u32 i = 0; i < n; i++) {
    Rng r = {hash_combine(seed, 617u), i, 0};
    float share = zone < s->zone_count && s->zones[zone].light_power > 0.f ? ZONE_SHARE : 0.f;
    float a = rand1(&r), b, q;
    rand2(&r, &b, &q);
    u32 first = 0, count = s->light_count;
    int own = a < share;
    if (own) { first = s->zones[zone].light_first; count = s->zones[zone].light_count; a /= share; }
    else a = (a - share) / (1.f - share);
    float x = a * (float)count;
    u32 j = (u32)x;
    if (j >= count) j = count - 1;
    const Light *g = &s->lights[first + j];
    if (x - (float)j >= (own ? g->prob : g->gprob)) g = &s->lights[own ? first + g->alias : g->galias];
    float su = fsqrt(b), b1 = 1.f - su, b2 = q * su;
    V3 to = v3(g->v0[0] + g->e1[0] * b1 + g->e2[0] * b2 - p.x, g->v0[1] + g->e1[1] * b1 + g->e2[1] * b2 - p.y, g->v0[2] + g->e1[2] * b1 + g->e2[2] * b2 - p.z);
    float d2 = dot3(to, to), dist = fsqrt(d2);
    if (dist < 1e-3f) continue;
    V3 d = scale3(to, 1.f / dist);
    float cl = -dot3(norm3(cross3(v3(g->e1[0], g->e1[1], g->e1[2]), v3(g->e2[0], g->e2[1], g->e2[2]))), d);
    if (cl <= 1e-4f) continue;
    V3 rad = v3(g->rad[0], g->rad[1], g->rad[2]);
    float pdf = lamp_area_pdf(s, lum3(rad), g->zone, zone) * fmax1(d2, 0.09f) / cl;
    if (pdf <= 1e-9f) continue;
    V3 vis = trace_shadow(s, p, d, dist * 0.999f - 2e-4f);
    if (max3(vis) > 0.f) probe_add(out, mul3(vis, rad), d, 1.f / (pdf * (float)n));
  }
  out[12] = inside / (float)rays;
  out[13] = near;
}

/* Light falling on a small surface at p facing n: total, then the part that comes straight or bounced from the sky and sun. */
static V3 irradiance(const Scene *s, const Camera *c, V3 p, V3 n, u32 rays, u32 seed) {
  V3 sum = v3(0, 0, 0);
  V3 t, b;
  basis(n, &t, &b);
  for (u32 i = 0; i < rays; i++) {
    Rng r = {hash_combine(seed, 991u), i, 0};
    float a, q, sn, cn;
    rand2(&r, &a, &q);
    float m = fsqrt(a);
    sincos_turn(q, &sn, &cn);
    V3 d = norm3(add3(add3(scale3(t, m * cn), scale3(b, m * sn)), scale3(n, fsqrt(fmax1(0.f, 1.f - a)))));
    V3 l = radiance(s, c, p, d, &r, 0, 0);
    if (l.x + l.y + l.z < 1e20f) sum = add3(sum, cap(l, c->clamp));
  }
  /* The sun disc is far too small to find by chance, so ask for it directly. */
  V3 sun = v3(0, 0, 0);
  float ns = dot3(n, s->sun_dir);
  if (ns > 0.f && max3(s->sun_e) > 0.f) sun = scale3(mul3(trace_shadow(s, p, s->sun_dir, SUN_REACH), s->sun_e), ns);
  return add3(scale3(sum, PI / (float)rays), sun);
}

#endif
