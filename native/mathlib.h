/* Small maths library. No libc is available in the WebAssembly build. */
#ifndef MATHLIB_H
#define MATHLIB_H
#include "kernel.h"

#define fsqrt __builtin_sqrtf
#define ffloor __builtin_floorf
#define fabs1 __builtin_fabsf

INLINE float fmin1(float a, float b) { return a < b ? a : b; }
INLINE float fmax1(float a, float b) { return a > b ? a : b; }
INLINE float clamp1(float x, float lo, float hi) { return x < lo ? lo : x > hi ? hi : x; }
INLINE float sat(float x) { return x < 0.f ? 0.f : x > 1.f ? 1.f : x; }
INLINE float mix1(float a, float b, float t) { return a + (b - a) * t; }
INLINE float sq(float x) { return x * x; }

INLINE u32 f2u(float f) { union { float f; u32 u; } c; c.f = f; return c.u; }
INLINE float u2f(u32 u) { union { float f; u32 u; } c; c.u = u; return c.f; }

/* Sine and cosine of an angle given in turns (1 = full circle). */
INLINE void sincos_turn(float t, float *s, float *c) {
  t = t - ffloor(t + 0.5f);
  float a = fabs1(t);
  /* Fold into an eighth of a turn. */
  float x = a > 0.25f ? 0.5f - a : a;
  int swap = x > 0.125f;
  float y = (swap ? 0.25f - x : x) * 6.28318530718f;
  float y2 = y * y;
  float sn = y * (1.f + y2 * (-0.16666666f + y2 * (0.00833333f - y2 * 0.00019841f)));
  float cs = 1.f + y2 * (-0.5f + y2 * (0.04166666f + y2 * (-0.00138889f + y2 * 0.0000248f)));
  float ss = swap ? cs : sn;
  float cc = swap ? sn : cs;
  *s = t < 0.f ? -ss : ss;
  *c = a > 0.25f ? -cc : cc;
}

INLINE float log2_1(float x) {
  u32 u = f2u(x);
  float e = (float)((int)(u >> 23) - 127);
  float m = u2f((u & 0x7fffffu) | 0x3f800000u);
  if (m > 1.41421356f) { m *= 0.5f; e += 1.f; }
  float t = (m - 1.f) / (m + 1.f);
  float t2 = t * t;
  return e + t * (2.88539052f + t2 * (0.96179669f + t2 * (0.57707802f + t2 * 0.4121985f)));
}

INLINE float exp2_1(float x) {
  x = clamp1(x, -126.f, 126.f);
  float f = ffloor(x);
  float r = x - f;
  float p = 1.f + r * (0.69314718f + r * (0.24022651f + r * (0.05550411f + r * (0.00961813f + r * 0.00133336f))));
  return p * u2f((u32)((int)f + 127) << 23);
}

INLINE float pow1(float a, float b) { return a <= 0.f ? 0.f : exp2_1(b * log2_1(a)); }
INLINE float exp1(float x) { return exp2_1(x * 1.44269504f); }

INLINE float atan2_1(float y, float x) {
  float ax = fabs1(x), ay = fabs1(y);
  float mx = fmax1(ax, ay), mn = fmin1(ax, ay);
  float a = mx > 0.f ? mn / mx : 0.f;
  float s = a * a;
  float r = a * (0.99997726f + s * (-0.33262347f + s * (0.19354346f + s * (-0.11643287f + s * (0.05265332f - s * 0.01172120f)))));
  if (ay > ax) r = 1.57079637f - r;
  if (x < 0.f) r = PI - r;
  return y < 0.f ? -r : r;
}

INLINE float acos1(float x) {
  float a = fabs1(x);
  float r = fsqrt(fmax1(0.f, 1.f - a)) * (1.5707288f + a * (-0.2121144f + a * (0.0742610f - a * 0.0187293f)));
  return x < 0.f ? PI - r : r;
}

INLINE V3 v3(float x, float y, float z) { V3 r = {x, y, z}; return r; }
INLINE V3 add3(V3 a, V3 b) { return v3(a.x + b.x, a.y + b.y, a.z + b.z); }
INLINE V3 sub3(V3 a, V3 b) { return v3(a.x - b.x, a.y - b.y, a.z - b.z); }
INLINE V3 mul3(V3 a, V3 b) { return v3(a.x * b.x, a.y * b.y, a.z * b.z); }
INLINE V3 scale3(V3 a, float k) { return v3(a.x * k, a.y * k, a.z * k); }
INLINE V3 mad3(V3 a, V3 b, float k) { return v3(a.x + b.x * k, a.y + b.y * k, a.z + b.z * k); }
INLINE float dot3(V3 a, V3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
INLINE V3 cross3(V3 a, V3 b) { return v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
INLINE float len3(V3 a) { return fsqrt(dot3(a, a)); }
INLINE V3 norm3(V3 a) { float l = dot3(a, a); return l > 1e-24f ? scale3(a, 1.f / fsqrt(l)) : v3(0, 1, 0); }
INLINE float lum3(V3 a) { return a.x * 0.2126f + a.y * 0.7152f + a.z * 0.0722f; }
INLINE float max3(V3 a) { return fmax1(a.x, fmax1(a.y, a.z)); }
INLINE V3 lerp3(V3 a, V3 b, float t) { return v3(mix1(a.x, b.x, t), mix1(a.y, b.y, t), mix1(a.z, b.z, t)); }
INLINE V3 reflect3(V3 v, V3 n) { return sub3(scale3(n, 2.f * dot3(v, n)), v); }

/* Two directions at right angles to n and to each other. */
INLINE void basis(V3 n, V3 *t, V3 *b) {
  float s = n.z >= 0.f ? 1.f : -1.f;
  float a = -1.f / (s + n.z);
  float c = n.x * n.y * a;
  *t = v3(1.f + s * n.x * n.x * a, s * c, -s * n.x);
  *b = v3(c, s + n.y * n.y * a, -n.y);
}

INLINE f4 splat(float x) { f4 r = {x, x, x, x}; return r; }
#ifdef __wasm_simd128__
#define min4(a, b) ((f4)__builtin_wasm_pmin_f32x4((a), (b)))
#define max4(a, b) ((f4)__builtin_wasm_pmax_f32x4((a), (b)))
#else
#define min4 __builtin_elementwise_min
#define max4 __builtin_elementwise_max
#endif

#ifdef __wasm__
#include <wasm_simd128.h>
INLINE int mask4(i4 m) { return (int)wasm_i32x4_bitmask((v128_t)m); }
#else
#include <immintrin.h>
INLINE int mask4(i4 m) { return _mm_movemask_ps((__m128)m); }
#endif

INLINE V3 xform_point(const float *m, V3 p) {
  return v3(m[0] * p.x + m[1] * p.y + m[2] * p.z + m[3], m[4] * p.x + m[5] * p.y + m[6] * p.z + m[7], m[8] * p.x + m[9] * p.y + m[10] * p.z + m[11]);
}
INLINE V3 xform_dir(const float *m, V3 d) {
  return v3(m[0] * d.x + m[1] * d.y + m[2] * d.z, m[4] * d.x + m[5] * d.y + m[6] * d.z, m[8] * d.x + m[9] * d.y + m[10] * d.z);
}
/* Normals go through the transpose of the inverse. */
INLINE V3 xform_normal(const float *inv, V3 n) {
  return v3(inv[0] * n.x + inv[4] * n.y + inv[8] * n.z, inv[1] * n.x + inv[5] * n.y + inv[9] * n.z, inv[2] * n.x + inv[6] * n.y + inv[10] * n.z);
}

INLINE V3 unpack_oct(u32 p) {
  float x = (float)(p & 0xffffu) * (2.f / 65535.f) - 1.f;
  float y = (float)(p >> 16) * (2.f / 65535.f) - 1.f;
  float z = 1.f - fabs1(x) - fabs1(y);
  float t = fmax1(-z, 0.f);
  x += x >= 0.f ? -t : t;
  y += y >= 0.f ? -t : t;
  return norm3(v3(x, y, z));
}

INLINE u32 hash_u32(u32 x) {
  x ^= x >> 16; x *= 0x7feb352du;
  x ^= x >> 15; x *= 0x846ca68bu;
  x ^= x >> 16;
  return x;
}
INLINE u32 hash_combine(u32 a, u32 b) { return hash_u32(a ^ (b + 0x9e3779b9u + (a << 6) + (a >> 2))); }

#endif
