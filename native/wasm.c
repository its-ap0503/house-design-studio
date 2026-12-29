/* Functions the app calls from its worker threads. All threads share one memory; the app hands out addresses. */
#include "scene.h"
#include "filter.h"

#define EXPORT(name) __attribute__((export_name(name)))

EXPORT("init") void w_init(void) { init_tables(); }
EXPORT("scene_size") u32 w_scene_size(void) { return sizeof(Scene); }

/* Builds the trees and light tables. Returns the bytes of `mem` in use, or 0 when it is too small. */
EXPORT("build") u32 w_build(Scene *s, u8 *block, u8 *texels, u8 *mem, u32 mem_size, u8 *tmp, u32 tmp_size) {
  Arena m = {mem, 0, mem_size, 0}, t = {tmp, 0, tmp_size, 0};
  if (!build_scene(s, block, texels, &m, &t)) return 0;
  return (u32)m.at;
}

/* Takes over another sky and sun that have been written into the block. */
EXPORT("relight") void w_relight(Scene *s, const u8 *block) { read_sky(s, block); }

EXPORT("tile") void w_tile(const Scene *s, const Camera *c, u32 x0, u32 y0, u32 x1, u32 y1, u32 first, u32 count, u32 seed, float *sum, float *extra) {
  render_tile(s, c, x0, y0, x1, y1, first, count, seed, sum, extra);
}

/* `pts` holds x, y, z and zone for every probe; `out` gets 16 floats each. */
EXPORT("probes") void w_probes(const Scene *s, const Camera *c, const float *pts, u32 first, u32 count, u32 rays, u32 seed, float *out) {
  for (u32 i = first; i < first + count; i++) {
    const float *p = pts + 4 * i;
    bake_probe(s, c, v3(p[0], p[1], p[2]), (u32)p[3], rays, seed + i * 7919u, out + 16 * i);
  }
}

/* `pts` holds position and normal for every point; `out` gets three floats each. */
EXPORT("light_at") void w_light_at(const Scene *s, const Camera *c, const float *pts, u32 first, u32 count, u32 rays, u32 seed, float *out) {
  for (u32 i = first; i < first + count; i++) {
    const float *p = pts + 6 * i;
    V3 e = irradiance(s, c, v3(p[0], p[1], p[2]), v3(p[3], p[4], p[5]), rays, seed + i * 104729u);
    out[3 * i] = e.x; out[3 * i + 1] = e.y; out[3 * i + 2] = e.z;
  }
}

/* What a ray hits: distance, entity slot, or a negative distance for nothing. */
EXPORT("cast") float w_cast(const Scene *s, float ox, float oy, float oz, float dx, float dy, float dz) {
  Hit h;
  return trace(s, v3(ox, oy, oz), v3(dx, dy, dz), 0.f, INF, &h) ? h.t : -1.f;
}

EXPORT("filter_prepare") void w_prepare(const float *sum, const float *extra, float *light, u32 width, u32 height, u32 y0, u32 y1, float samples) { filter_prepare(sum, extra, light, width, height, y0, y1, samples); }
EXPORT("filter_pass") void w_pass(const float *src, float *dst, const float *extra, u32 width, u32 height, u32 y0, u32 y1, int step, float samples, float strength) { filter_pass(src, dst, extra, width, height, y0, y1, step, samples, strength); }
EXPORT("filter_finish") void w_finish(const float *light, const float *extra, float *rgb, u32 width, u32 y0, u32 y1, float samples) { filter_finish(light, extra, rgb, width, y0, y1, samples); }
