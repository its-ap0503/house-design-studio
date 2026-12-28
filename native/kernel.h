/*
 * House Design Studio path tracer: shared definitions.
 *
 * The same source is compiled to WebAssembly for the app and to a native program for tests.
 * Units: metres, kilolux and kilocandela per square metre, linear sRGB primaries.
 */
#ifndef KERNEL_H
#define KERNEL_H

typedef unsigned int u32;
typedef int i32;
typedef unsigned char u8;
typedef unsigned long long u64;
typedef float f4 __attribute__((vector_size(16)));
typedef int i4 __attribute__((vector_size(16)));
typedef u32 u4 __attribute__((vector_size(16)));

#define INLINE static inline __attribute__((always_inline))
#define NOINLINE __attribute__((noinline))
#define PI 3.14159265358979f
#define INV_PI 0.318309886183791f
#define INF 1e30f

typedef struct {
  float x, y, z;
} V3;

/* Four children per node, bounds stored side by side so that they are tested together. 128 bytes. */
typedef struct {
  f4 lo_x, hi_x, lo_y, hi_y, lo_z, hi_z;
  u32 child[4];
  u32 pad[4];
} Node;

#define EMPTY 0xffffffffu
#define LEAF 0x80000000u

/* Up to four triangles, tested together. 160 bytes. */
typedef struct {
  f4 v0x, v0y, v0z, e1x, e1y, e1z, e2x, e2y, e2z;
  u32 id[4];
} Packet;

typedef struct {
  u32 a, b, c, slot;
} Tri;

/* Normal packed as two 16-bit octahedral coordinates. */
typedef struct {
  u32 n;
  float u, v;
} Vert;

#define INST_INDOOR 1u
#define INST_NO_SHADOW 2u

typedef struct {
  float w2o[12];
  float o2w[12];
  u32 node_base, packet_base, tri_base, vert_base;
  u32 mat_base, flags, entity, pad;
} Instance;

#define MAT_GLASS 1u       /* thin clear sheet, light passes straight through */
#define MAT_TRANSLUCENT 2u /* cloth, leaves, lamp shades */
#define MAT_WATER 4u
#define MAT_EMISSIVE 8u
#define MAT_UNIT_UV 16u
#define MAT_FOLIAGE 32u

/* 24 floats. */
typedef struct {
  float r, g, b, rough;
  float metal, trans, ior, coat;
  float sheen, emit_r, emit_g, emit_b;
  float uv_scale, uv_cos, uv_sin, relief;
  i32 color_tex, detail_tex;
  u32 flags;
  float coat_rough;
  float pad[4];
} Material;

typedef struct {
  u32 offset, w, h, pad;
} Texture;

/*
 * World-space emissive triangle. Lights are sorted by zone (room). `prob` and `alias` pick within the
 * zone, `gprob` and `galias` pick from the whole house; both tables follow the emitted power.
 */
typedef struct {
  float v0[3], area;
  float e1[3], prob;
  float e2[3];
  u32 alias;
  float rad[3];
  u32 zone;
  float gprob;
  u32 galias;
  float pad[2];
} Light;

/* Window or other opening through which the sky lights a room. `n` points into the room. */
typedef struct {
  float c[3], hu;
  float u[3], hv;
  float v[3], area;
  float n[3];
  u32 zone;
} Portal;

/* A room, or the outdoors for zone 0. */
typedef struct {
  u32 light_first, light_count;
  float light_power;
  u32 pad;
} Zone;

/* What a mesh slot looks like and which room it faces. */
typedef struct {
  u32 material, zone;
} Slot;

typedef struct {
  /* BVH */
  Node *nodes;
  Packet *packets;
  u32 node_count, packet_count;
  u32 tlas_root;
  /* geometry */
  Tri *tris;
  Vert *verts;
  Instance *instances;
  u32 instance_count;
  /* looks */
  Slot *slots;
  Material *materials;
  Texture *textures;
  u8 *texels;
  /* light */
  Light *lights;
  u32 light_count;
  float light_power;
  Portal *portals;
  u32 portal_count;
  Zone *zones;
  u32 zone_count;
  /* sky: w by h RGB radiance, latitude from zenith to nadir */
  float *env;
  float *env_cdf;  /* per row, w + 1 entries each */
  float *env_marg; /* h + 1 entries */
  u32 env_w, env_h;
  float env_sum;
  V3 sun_dir, sun_e; /* direction to the sun, irradiance on a surface facing it */
  float sun_cos;     /* cosine of the disc's half angle */
  float env_rot;
} Scene;

typedef struct {
  V3 pos, right, up, fwd;
  float tan_x, tan_y;
  float aperture, focus;
  u32 mode; /* 0 perspective, 1 orthographic, 2 panorama */
  u32 width, height;
  u32 max_depth;
  float clamp;
  float shift_x, shift_y;
  u32 flags;
} Camera;

#define CAM_CLAY 1u     /* everything in one light grey */
#define CAM_NO_LAMPS 2u /* lamps seen directly add nothing, because they are counted another way */
#define CAM_NO_SKY 4u   /* the same for the sky */

#endif
