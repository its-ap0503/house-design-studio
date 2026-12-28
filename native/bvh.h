/* Builds four-way bounding volume trees with binned surface-area splits. */
#ifndef BVH_H
#define BVH_H
#include "mathlib.h"

typedef struct { float lo[3], hi[3]; } Box;

INLINE void box_empty(Box *b) {
  for (int k = 0; k < 3; k++) { b->lo[k] = INF; b->hi[k] = -INF; }
}
INLINE void box_grow(Box *b, const Box *o) {
  for (int k = 0; k < 3; k++) { b->lo[k] = fmin1(b->lo[k], o->lo[k]); b->hi[k] = fmax1(b->hi[k], o->hi[k]); }
}
INLINE float box_half_area(const Box *b) {
  float x = b->hi[0] - b->lo[0], y = b->hi[1] - b->lo[1], z = b->hi[2] - b->lo[2];
  return x < 0.f ? 0.f : x * y + y * z + z * x;
}

#define BINS 12

typedef struct {
  const Box *boxes; /* one per primitive */
  u32 *order;       /* primitive indices, rearranged in place */
  Node *nodes;
  u32 node_count;
  u32 leaf_size;
  /* Called when a leaf is made. Returns the value stored in the child slot. */
  u32 (*make_leaf)(void *user, const u32 *prims, u32 count);
  void *user;
} Builder;

typedef struct { u32 first, count; Box box; } Range;

/* Splits a range in two. Returns 0 when it should stay together. */
static int split_range(Builder *b, const Range *r, Range *left, Range *right) {
  if (r->count <= 1) return 0;
  Box cb;
  box_empty(&cb);
  for (u32 i = 0; i < r->count; i++) {
    const Box *p = &b->boxes[b->order[r->first + i]];
    for (int k = 0; k < 3; k++) {
      float c = p->lo[k] + p->hi[k];
      cb.lo[k] = fmin1(cb.lo[k], c);
      cb.hi[k] = fmax1(cb.hi[k], c);
    }
  }
  float best = INF;
  int axis = -1, at = 0;
  for (int k = 0; k < 3; k++) {
    float ext = cb.hi[k] - cb.lo[k];
    if (ext < 1e-7f) continue;
    Box bb[BINS];
    u32 cnt[BINS];
    for (int i = 0; i < BINS; i++) { box_empty(&bb[i]); cnt[i] = 0; }
    float inv = (float)BINS * 0.9999f / ext;
    for (u32 i = 0; i < r->count; i++) {
      const Box *p = &b->boxes[b->order[r->first + i]];
      int q = (int)((p->lo[k] + p->hi[k] - cb.lo[k]) * inv);
      if (q < 0) q = 0;
      if (q >= BINS) q = BINS - 1;
      cnt[q]++;
      box_grow(&bb[q], p);
    }
    float la[BINS];
    u32 ln[BINS];
    Box acc;
    box_empty(&acc);
    u32 n = 0;
    for (int i = 0; i < BINS - 1; i++) { box_grow(&acc, &bb[i]); n += cnt[i]; la[i] = box_half_area(&acc); ln[i] = n; }
    box_empty(&acc);
    n = 0;
    for (int i = BINS - 1; i > 0; i--) {
      box_grow(&acc, &bb[i]);
      n += cnt[i];
      if (!n || !ln[i - 1]) continue;
      float cost = la[i - 1] * (float)ln[i - 1] + box_half_area(&acc) * (float)n;
      if (cost < best) { best = cost; axis = k; at = i; }
    }
  }
  u32 mid;
  if (axis < 0) {
    if (r->count <= b->leaf_size) return 0;
    mid = r->count / 2;
  } else {
    float whole = box_half_area(&r->box) * (float)r->count;
    if (r->count <= b->leaf_size && best >= whole) return 0;
    float ext = cb.hi[axis] - cb.lo[axis];
    float inv = (float)BINS * 0.9999f / ext;
    u32 i = 0, j = r->count;
    u32 *o = b->order + r->first;
    while (i < j) {
      const Box *p = &b->boxes[o[i]];
      int q = (int)((p->lo[axis] + p->hi[axis] - cb.lo[axis]) * inv);
      if (q >= BINS) q = BINS - 1;
      if (q < at) i++;
      else { j--; u32 t = o[i]; o[i] = o[j]; o[j] = t; }
    }
    mid = i;
    if (mid == 0 || mid == r->count) mid = r->count / 2;
  }
  left->first = r->first; left->count = mid;
  right->first = r->first + mid; right->count = r->count - mid;
  box_empty(&left->box); box_empty(&right->box);
  for (u32 i = 0; i < left->count; i++) box_grow(&left->box, &b->boxes[b->order[left->first + i]]);
  for (u32 i = 0; i < right->count; i++) box_grow(&right->box, &b->boxes[b->order[right->first + i]]);
  return 1;
}

static u32 build_node(Builder *b, const Range *r, int depth) {
  Range kids[4];
  int n = 1;
  kids[0] = *r;
  /* Open the largest child until there are four. */
  while (n < 4) {
    int pick = -1;
    float size = -1.f;
    for (int i = 0; i < n; i++) {
      if (kids[i].count <= b->leaf_size && !(n == 1)) { if (kids[i].count <= 1) continue; }
      float a = box_half_area(&kids[i].box);
      if (kids[i].count > b->leaf_size) a += 1e6f;
      if (a > size) { size = a; pick = i; }
    }
    if (pick < 0) break;
    Range l, q;
    if (kids[pick].count <= b->leaf_size && n > 1) break;
    if (!split_range(b, &kids[pick], &l, &q)) break;
    kids[pick] = l;
    kids[n++] = q;
  }
  u32 me = b->node_count++;
  u32 child[4] = {EMPTY, EMPTY, EMPTY, EMPTY};
  for (int i = 0; i < n; i++) {
    if (kids[i].count <= b->leaf_size || depth > 58) {
      child[i] = LEAF | b->make_leaf(b->user, b->order + kids[i].first, kids[i].count);
    } else child[i] = build_node(b, &kids[i], depth + 1);
  }
  Node *nd = &b->nodes[me];
  float *f = (float *)nd;
  for (int i = 0; i < 4; i++) {
    int live = i < n;
    f[0 + i] = live ? kids[i].box.lo[0] : INF;
    f[4 + i] = live ? kids[i].box.hi[0] : -INF;
    f[8 + i] = live ? kids[i].box.lo[1] : INF;
    f[12 + i] = live ? kids[i].box.hi[1] : -INF;
    f[16 + i] = live ? kids[i].box.lo[2] : INF;
    f[20 + i] = live ? kids[i].box.hi[2] : -INF;
    nd->child[i] = child[i];
    nd->pad[i] = 0;
  }
  return me;
}

#endif
