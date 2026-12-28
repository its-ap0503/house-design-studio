/* Ray casting against the two-level tree. */
#ifndef TRACE_H
#define TRACE_H
#include "mathlib.h"

typedef struct {
  float t, u, v;
  u32 inst, prim; /* prim = packet * 4 + lane, relative to the whole packet array */
} Hit;

typedef struct {
  f4 ox, oy, oz, ix, iy, iz;
  int sx, sy, sz;
} RayBox;

INLINE float safe_inv(float d) { return 1.f / (fabs1(d) > 1e-20f ? d : (d < 0.f ? -1e-20f : 1e-20f)); }

INLINE void setup_box(RayBox *r, V3 o, V3 d) {
  float ix = safe_inv(d.x), iy = safe_inv(d.y), iz = safe_inv(d.z);
  r->ox = splat(o.x); r->oy = splat(o.y); r->oz = splat(o.z);
  r->ix = splat(ix); r->iy = splat(iy); r->iz = splat(iz);
  r->sx = ix < 0.f; r->sy = iy < 0.f; r->sz = iz < 0.f;
}

/* Tests the four children. Returns a bit per child and the entry distances. */
INLINE int test_node(const Node *n, const RayBox *r, float tmin, float tmax, f4 *near) {
  const f4 *b = (const f4 *)n;
  f4 x0 = (b[r->sx] - r->ox) * r->ix, x1 = (b[1 - r->sx] - r->ox) * r->ix;
  f4 y0 = (b[2 + r->sy] - r->oy) * r->iy, y1 = (b[3 - r->sy] - r->oy) * r->iy;
  f4 z0 = (b[4 + r->sz] - r->oz) * r->iz, z1 = (b[5 - r->sz] - r->oz) * r->iz;
  f4 a = max4(max4(x0, y0), max4(z0, splat(tmin)));
  f4 c = min4(min4(x1, y1), min4(z1, splat(tmax)));
  *near = a;
  return mask4((i4)(a <= c * splat(1.0000004f)));
}

typedef struct { u32 child; float t; } Entry;

/* Pushes the children that were hit, farthest first, and returns the new stack height. */
INLINE int push_hits(Entry *st, int sp, const Node *n, int m, const f4 *near) {
  Entry h[4];
  int k = 0;
  while (m) {
    int i = __builtin_ctz((unsigned)m);
    m &= m - 1;
    Entry e = {n->child[i], ((const float *)near)[i]};
    int j = k++;
    while (j > 0 && h[j - 1].t < e.t) { h[j] = h[j - 1]; j--; }
    h[j] = e;
  }
  for (int i = 0; i < k; i++) st[sp++] = h[i];
  return sp;
}

/* Tests four triangles; returns a bit per hit lane. */
INLINE int test_packet(const Packet *p, V3 o, V3 d, float tmin, float tmax, f4 *tt, f4 *uu, f4 *vv) {
  f4 dx = splat(d.x), dy = splat(d.y), dz = splat(d.z);
  f4 px = dy * p->e2z - dz * p->e2y;
  f4 py = dz * p->e2x - dx * p->e2z;
  f4 pz = dx * p->e2y - dy * p->e2x;
  f4 det = p->e1x * px + p->e1y * py + p->e1z * pz;
  f4 inv = splat(1.f) / det;
  f4 tx = splat(o.x) - p->v0x, ty = splat(o.y) - p->v0y, tz = splat(o.z) - p->v0z;
  f4 u = (tx * px + ty * py + tz * pz) * inv;
  f4 qx = ty * p->e1z - tz * p->e1y;
  f4 qy = tz * p->e1x - tx * p->e1z;
  f4 qz = tx * p->e1y - ty * p->e1x;
  f4 v = (dx * qx + dy * qy + dz * qz) * inv;
  f4 t = (p->e2x * qx + p->e2y * qy + p->e2z * qz) * inv;
  f4 z = splat(0.f);
  i4 m = (det != z) & (u >= splat(-1e-6f)) & (v >= splat(-1e-6f)) & (u + v <= splat(1.000001f)) & (t > splat(tmin)) & (t < splat(tmax));
  *tt = t; *uu = u; *vv = v;
  return mask4(m);
}

static int trace(const Scene *s, V3 o, V3 d, float tmin, float tmax, Hit *hit) {
  Entry outer[96];
  Entry inner[96];
  RayBox rb;
  setup_box(&rb, o, d);
  hit->t = tmax;
  hit->inst = EMPTY;
  int sp = 0;
  outer[sp].child = s->tlas_root;
  outer[sp++].t = tmin;
  while (sp) {
    Entry e = outer[--sp];
    if (e.t >= hit->t) continue;
    if (!(e.child & LEAF)) {
      const Node *n = &s->nodes[e.child];
      f4 near;
      int m = test_node(n, &rb, tmin, hit->t, &near);
      if (m) sp = push_hits(outer, sp, n, m, &near);
      continue;
    }
    u32 ii = e.child & ~LEAF;
    const Instance *in = &s->instances[ii];
    V3 lo = xform_point(in->w2o, o), ld = xform_dir(in->w2o, d);
    RayBox lb;
    setup_box(&lb, lo, ld);
    const Node *nodes = s->nodes + in->node_base;
    int q = 0;
    inner[q].child = 0;
    inner[q++].t = e.t;
    while (q) {
      Entry f = inner[--q];
      if (f.t >= hit->t) continue;
      if (f.child & LEAF) {
        u32 pi = in->packet_base + (f.child & ~LEAF);
        f4 t, u, v;
        int m = test_packet(&s->packets[pi], lo, ld, tmin, hit->t, &t, &u, &v);
        while (m) {
          int i = __builtin_ctz((unsigned)m);
          m &= m - 1;
          float ti = ((float *)&t)[i];
          if (ti < hit->t) {
            hit->t = ti;
            hit->u = ((float *)&u)[i];
            hit->v = ((float *)&v)[i];
            hit->inst = ii;
            hit->prim = pi * 4 + (u32)i;
          }
        }
        continue;
      }
      const Node *n = &nodes[f.child];
      f4 near;
      int m = test_node(n, &lb, tmin, hit->t, &near);
      if (m) q = push_hits(inner, q, n, m, &near);
    }
  }
  return hit->inst != EMPTY;
}

INLINE float schlick(float f0, float c) {
  float k = 1.f - sat(c);
  float k2 = k * k;
  return f0 + (1.f - f0) * k2 * k2 * k;
}

/* Share of light that gets from o along d for a distance tmax. Clear glass dims it, everything else blocks it. */
static V3 trace_shadow(const Scene *s, V3 o, V3 d, float tmax) {
  Entry outer[96];
  Entry inner[96];
  RayBox rb;
  const float tmin = 0.f;
  V3 through = v3(1, 1, 1);
  setup_box(&rb, o, d);
  int sp = 0;
  outer[sp].child = s->tlas_root;
  outer[sp++].t = tmin;
  while (sp) {
    Entry e = outer[--sp];
    if (!(e.child & LEAF)) {
      const Node *n = &s->nodes[e.child];
      f4 near;
      int m = test_node(n, &rb, tmin, tmax, &near);
      if (m) sp = push_hits(outer, sp, n, m, &near);
      continue;
    }
    const Instance *in = &s->instances[e.child & ~LEAF];
    if (in->flags & INST_NO_SHADOW) continue;
    V3 lo = xform_point(in->w2o, o), ld = xform_dir(in->w2o, d);
    RayBox lb;
    setup_box(&lb, lo, ld);
    const Node *nodes = s->nodes + in->node_base;
    int q = 0;
    inner[q].child = 0;
    inner[q++].t = e.t;
    while (q) {
      Entry f = inner[--q];
      if (f.child & LEAF) {
        const Packet *p = &s->packets[in->packet_base + (f.child & ~LEAF)];
        f4 t, u, v;
        int m = test_packet(p, lo, ld, tmin, tmax, &t, &u, &v);
        while (m) {
          int i = __builtin_ctz((unsigned)m);
          m &= m - 1;
          const Tri *tri = &s->tris[in->tri_base + p->id[i]];
          const Material *mt = &s->materials[s->slots[in->mat_base + tri->slot].material];
          if (!(mt->flags & (MAT_GLASS | MAT_WATER))) return v3(0, 0, 0);
          V3 e1 = v3(((float *)&p->e1x)[i], ((float *)&p->e1y)[i], ((float *)&p->e1z)[i]);
          V3 e2 = v3(((float *)&p->e2x)[i], ((float *)&p->e2y)[i], ((float *)&p->e2z)[i]);
          V3 n = norm3(xform_normal(in->w2o, cross3(e1, e2)));
          float k = 1.f - schlick(0.04f, fabs1(dot3(n, d)));
          through = mul3(through, scale3(v3(mt->r, mt->g, mt->b), k));
          if (max3(through) < 0.004f) return v3(0, 0, 0);
        }
        continue;
      }
      const Node *n = &nodes[f.child];
      f4 near;
      int m = test_node(n, &lb, tmin, tmax, &near);
      if (m) q = push_hits(inner, q, n, m, &near);
    }
  }
  return through;
}

#endif
