/* Command line renderer used for tests: hds-render scene.bin textures.bin out.bin width height samples threads */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <malloc.h>
#undef near
#undef far
#define aligned_alloc(align, size) _aligned_malloc(size, align)
typedef HANDLE Thread;
#define THREAD_FN DWORD WINAPI
#define thread_start(t, fn) (*(t) = CreateThread(0, 16u << 20, fn, 0, 0, 0))
#define thread_join(t) WaitForSingleObject(t, INFINITE)
#else
#include <pthread.h>
#include <time.h>
typedef pthread_t Thread;
#define THREAD_FN void *
#define thread_start(t, fn) pthread_create(t, 0, fn, 0)
#define thread_join(t) pthread_join(t, 0)
#endif
#include "scene.h"

static Scene scene;
static Camera cam;
static float *sum, *extra;
static u32 samples, tiles_x, tiles_y;
static u32 next_tile;
#define TILE 32u

#ifdef _WIN32
static double now(void) { LARGE_INTEGER t, f; QueryPerformanceCounter(&t); QueryPerformanceFrequency(&f); return (double)t.QuadPart / (double)f.QuadPart; }
#else
static double now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (double)t.tv_sec + 1e-9 * (double)t.tv_nsec; }
#endif

static THREAD_FN worker(void *arg) {
  (void)arg;
  for (;;) {
    u32 t = __atomic_fetch_add(&next_tile, 1, __ATOMIC_RELAXED);
    if (t >= tiles_x * tiles_y) return 0;
    u32 x = (t % tiles_x) * TILE, y = (t / tiles_x) * TILE;
    u32 x1 = x + TILE < cam.width ? x + TILE : cam.width, y1 = y + TILE < cam.height ? y + TILE : cam.height;
    render_tile(&scene, &cam, x, y, x1, y1, 0, samples, 0, sum, extra);
  }
}

static u8 *load(const char *path, u64 *size) {
  FILE *f = fopen(path, "rb");
  if (!f) { fprintf(stderr, "cannot open %s\n", path); exit(1); }
  fseek(f, 0, SEEK_END);
  long n = ftell(f);
  rewind(f);
  u8 *p = aligned_alloc(64, ((u64)n + 127) & ~63ull);
  if (fread(p, 1, (u64)n, f) != (u64)n) exit(1);
  fclose(f);
  if (size) *size = (u64)n;
  return p;
}

int main(int argc, char **argv) {
  if (argc < 5) return 2;
  init_tables();
  u8 *block = load(argv[1], 0);
  u8 *tex = load(argv[2], 0);
  FILE *cf = fopen(argv[3], "rb");
  if (!cf || fread(&cam, sizeof cam, 1, cf) != 1) { fprintf(stderr, "bad camera\n"); return 1; }
  fclose(cf);
  samples = (u32)atoi(argv[5]);
  int threads = argc > 6 ? atoi(argv[6]) : 4;
  u64 big = 3000ull << 20;
  Arena mem = {aligned_alloc(64, big), 0, big, 0}, tmp = {aligned_alloc(64, 512ull << 20), 0, 512ull << 20, 0};
  double t0 = now();
  if (!build_scene(&scene, block, tex, &mem, &tmp)) { fprintf(stderr, "out of memory\n"); return 1; }
  double t1 = now();
  sum = calloc((u64)cam.width * cam.height * 4, 4);
  extra = calloc((u64)cam.width * cam.height * 8, 4);
  tiles_x = (cam.width + TILE - 1) / TILE;
  tiles_y = (cam.height + TILE - 1) / TILE;
  Thread th[64];
  if (threads > 64) threads = 64;
  for (int i = 0; i < threads; i++) thread_start(&th[i], worker);
  for (int i = 0; i < threads; i++) thread_join(th[i]);
  double t2 = now();
  FILE *out = fopen(argv[4], "wb");
  fwrite(sum, 4, (u64)cam.width * cam.height * 4, out);
  fwrite(extra, 4, (u64)cam.width * cam.height * 8, out);
  fclose(out);
  fprintf(stderr, "build %.0f ms, render %.2f s, %u nodes, %u packets, %u instances, %u lamps, %u windows\n", (t1 - t0) * 1e3, t2 - t1, scene.node_count, scene.packet_count, scene.instance_count, scene.light_count, scene.portal_count);
  return 0;
}
