/*
 * Built-in noise filter, used for the quick preview and when Open Image Denoise is not at hand.
 * Edge-avoiding wavelet passes over light divided by surface colour, guided by normal, depth and noise level.
 */
#ifndef FILTER_H
#define FILTER_H
#include "kernel.h"
#include "mathlib.h"

/* Noise of one pixel: how far its average may be off, as a variance of the light divided by surface colour. */
INLINE float filter_noise(const float *s, const float *e, float k, float samples) {
  float m = (0.2126f * s[0] + 0.7152f * s[1] + 0.0722f * s[2]) * k;
  float a = (0.2126f * e[0] + 0.7152f * e[1] + 0.0722f * e[2]) * k + 0.02f;
  float v = fmax1(0.f, s[3] * k - m * m) / (samples > 1.5f ? samples - 1.f : 1.f);
  if (samples < 4.f) v = fmax1(v, m * m * 0.5f);
  return v / (a * a);
}

/*
 * Splits averaged light into surface colour and lighting. `light` gets rgb and an estimate of its variance. A few samples
 * say little about the noise: where all of them missed the lamp a pixel looks calm and dark, and would keep out the light
 * of its neighbours. So the noise of the neighbours on the same surface counts as well.
 */
static void filter_prepare(const float *sum, const float *extra, float *light, u32 width, u32 height, u32 y0, u32 y1, float samples) {
  float k = 1.f / samples;
  int reach = samples < 24.f ? 3 : samples < 96.f ? 2 : samples < 400.f ? 1 : 0;
  for (u32 y = y0; y < y1; y++) for (u32 x = 0; x < width; x++) {
    u64 i = (u64)y * width + x;
    const float *s = sum + 4 * i, *e = extra + 8 * i;
    float *o = light + 4 * i;
    o[0] = s[0] * k / (e[0] * k + 0.02f);
    o[1] = s[1] * k / (e[1] * k + 0.02f);
    o[2] = s[2] * k / (e[2] * k + 0.02f);
    o[3] = filter_noise(s, e, k, samples);
    if (e[7] * k < 0.02f) continue;
    float depth = e[3] / e[7], v = 0.f, n = 0.f;
    for (int dy = -reach; dy <= reach; dy++) for (int dx = -reach; dx <= reach; dx++) {
      int px = (int)x + dx, py = (int)y + dy;
      if (px < 0 || py < 0 || px >= (int)width || py >= (int)height) continue;
      u64 j = (u64)py * width + (u32)px;
      const float *f = extra + 8 * j;
      if (f[7] * k < 0.02f || fabs1(f[3] / f[7] - depth) > 0.06f * depth + 0.02f) continue;
      if (e[4] * f[4] + e[5] * f[5] + e[6] * f[6] < 0.7f * samples * samples) continue;
      v += filter_noise(sum + 4 * j, f, k, samples);
      n += 1.f;
    }
    if (n > 0.f) o[3] = fmax1(o[3], v / n);
  }
}

/* One pass with holes of `step` pixels between taps. */
static void filter_pass(const float *src, float *dst, const float *extra, u32 width, u32 height, u32 y0, u32 y1, int step, float samples, float strength) {
  static const float w1[3] = {0.375f, 0.25f, 0.0625f};
  float k = 1.f / samples;
  /* Relief of the surface makes directions noisy too at first, so they count for less until there are enough samples. */
  int bends = samples < 64.f ? 3 : 5;
  for (u32 y = y0; y < y1; y++) for (u32 x = 0; x < width; x++) {
    u64 i = (u64)y * width + x;
    const float *c = src + 4 * i, *e = extra + 8 * i;
    float hit = e[7] * k;
    float *o = dst + 4 * i;
    if (hit < 0.02f) { o[0] = c[0]; o[1] = c[1]; o[2] = c[2]; o[3] = c[3]; continue; }
    float depth = e[3] / e[7];
    float nx = e[4], ny = e[5], nz = e[6];
    float nl = 1.f / fsqrt(fmax1(1e-8f, nx * nx + ny * ny + nz * nz));
    nx *= nl; ny *= nl; nz *= nl;
    float lc = 0.2126f * c[0] + 0.7152f * c[1] + 0.0722f * c[2];
    /* Noise level averaged over the nearest pixels, which is steadier than a single one. */
    float var = 0.f, vw = 0.f, mean = 0.f;
    for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
      int px = (int)x + dx, py = (int)y + dy;
      if (px < 0 || py < 0 || px >= (int)width || py >= (int)height) continue;
      float w = (dx ? 0.5f : 1.f) * (dy ? 0.5f : 1.f);
      const float *t = src + 4 * ((u64)py * width + (u32)px);
      var += w * t[3];
      mean += w * (0.2126f * t[0] + 0.7152f * t[1] + 0.0722f * t[2]);
      vw += w;
    }
    /* With few samples the noise level itself is a guess, so allow for some more. */
    float il = 1.f / (strength * fsqrt(fmax1(var / vw, 0.f)) + 1e-5f + (0.01f + 0.5f * fsqrt(k)) * mean / vw);
    float ar = e[0] * k, ag = e[1] * k, ab = e[2] * k;
    float sr = 0.f, sg = 0.f, sb = 0.f, sv = 0.f, sw = 0.f;
    for (int dy = -2; dy <= 2; dy++) {
      int py = (int)y + dy * step;
      if (py < 0 || py >= (int)height) continue;
      for (int dx = -2; dx <= 2; dx++) {
        int px = (int)x + dx * step;
        if (px < 0 || px >= (int)width) continue;
        u64 j = (u64)py * width + (u32)px;
        const float *q = src + 4 * j, *f = extra + 8 * j;
        if (f[7] * k < 0.02f) continue;
        float w = w1[dx < 0 ? -dx : dx] * w1[dy < 0 ? -dy : dy];
        if (j != i) {
          float mx = f[4], my = f[5], mz = f[6];
          float ml = 1.f / fsqrt(fmax1(1e-8f, mx * mx + my * my + mz * mz));
          float nn = fmax1(0.f, (nx * mx + ny * my + nz * mz) * ml);
          for (int b = 0; b < bends; b++) nn *= nn;
          float dd = fabs1(f[3] / f[7] - depth) / (0.012f * depth * (float)step + 0.01f);
          float da = fabs1(f[0] * k - ar) + fabs1(f[1] * k - ag) + fabs1(f[2] * k - ab);
          float lq = 0.2126f * q[0] + 0.7152f * q[1] + 0.0722f * q[2];
          float dl = fabs1(lq - lc) * il;
          w *= nn / (1.f + dd * dd) / (1.f + 60.f * da * da) / (1.f + dl * dl * (0.6f + 0.4f * dl * dl));
        }
        sr += w * q[0]; sg += w * q[1]; sb += w * q[2]; sv += w * w * q[3]; sw += w;
      }
    }
    /* A pixel on the edge of something belongs to two surfaces and finds nobody like it. It takes the light around it. */
    if (step == 1 && sw < 0.25f) {
      float rel = var / vw / (mean * mean / (vw * vw) + 1e-6f);
      float near = 0.06f * rel / (rel + 1.f);
      for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) {
        int px = (int)x + dx, py = (int)y + dy;
        if ((!dx && !dy) || px < 0 || py < 0 || px >= (int)width || py >= (int)height) continue;
        u64 j = (u64)py * width + (u32)px;
        const float *q = src + 4 * j, *f = extra + 8 * j;
        if (f[7] * k < 0.02f) continue;
        sr += near * q[0]; sg += near * q[1]; sb += near * q[2]; sv += near * near * q[3]; sw += near;
      }
    }
    float iw = 1.f / sw;
    o[0] = sr * iw; o[1] = sg * iw; o[2] = sb * iw; o[3] = sv * iw * iw;
  }
}

/* Puts surface colour back. Writes three floats a pixel. */
static void filter_finish(const float *light, const float *extra, float *rgb, u32 width, u32 y0, u32 y1, float samples) {
  float k = 1.f / samples;
  for (u32 y = y0; y < y1; y++) for (u32 x = 0; x < width; x++) {
    u64 i = (u64)y * width + x;
    const float *l = light + 4 * i, *e = extra + 8 * i;
    rgb[3 * i] = l[0] * (e[0] * k + 0.02f);
    rgb[3 * i + 1] = l[1] * (e[1] * k + 0.02f);
    rgb[3 * i + 2] = l[2] * (e[2] * k + 0.02f);
  }
}

#endif
