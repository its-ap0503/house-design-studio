import * as THREE from 'three';
import { hexToRgb, toLinear } from '@/catalog/colour';
import { material } from '@/catalog/materials';
import { type TextureSet, UNIT_PATTERNS, hasTexture } from '@/catalog/textures';
import type { Material, MaterialRef, Project, Vec3 } from '@/model/types';
import { textureKey } from '@/render/pack';
import { textureFor } from './textures';

/** Light inside one room (or around the house), as worked out by the path tracer. */
export interface RoomLight {
  /** Grid of light probes: three stacked blocks for red, green and blue, each with four values. */
  volume: THREE.Data3DTexture | null;
  min: THREE.Vector3;
  size: THREE.Vector3;
  dims: THREE.Vector3;
  /** Picture of the surroundings for reflections. */
  env: THREE.Texture | null;
  /** Walls of the room, so that reflections line up with them. Empty outdoors. */
  box: THREE.Box3 | null;
  eye: THREE.Vector3;
  /** Its pictures belong to whoever worked them out, and stay when other light takes over. */
  lent?: boolean;
}

const VERTEX_HEAD = /* glsl */ `
uniform vec3 uvSpin;
varying vec2 vSurf;
varying vec3 vAt;
`;

const HEAD = /* glsl */ `
varying vec2 vSurf;
varying vec3 vAt;
uniform sampler2D mapColour;
uniform sampler2D mapDetail;
uniform float relief;
uniform float thin;
uniform highp sampler3D lightGrid;
uniform vec3 gridMin, gridSize, gridDims;
uniform vec3 boxMin, boxMax, boxEye;
uniform float ambient, borrowed;
/* Switches and not defines: textures and light arrive in the middle of the work, and a new shader each time would make the view stutter. */
uniform bool textured, gridded, boxed;

/* Light from outside. In a room whose own light is not known yet it loses the blue of the sky, as pale walls and lamps would see to. */
vec3 lend(vec3 c) { return mix(c, dot(c, vec3(0.2126, 0.7152, 0.0722)) * vec3(1.1, 1.0, 0.86), borrowed) * ambient; }

float lobe(vec4 c, vec3 n) {
  float r0 = max(c.x * 0.282095, 1e-6);
  vec3 r1 = c.yzw * 0.162868;
  float l = length(r1);
  float r = min(l / r0, 0.96);
  if (r < 1e-3) return r0;
  float q = 0.5 * (1.0 + dot(r1 / l, n));
  float p = 1.0 + 2.0 * r;
  float a = (1.0 - r) / (1.0 + r);
  return r0 * (a + (1.0 - a) * (p + 1.0) * pow(max(q, 1e-4), p));
}

/* Light falling on a surface at p that faces n. */
vec3 gridLight(vec3 p, vec3 n) {
  vec3 t = clamp((p + n * 0.22 - gridMin) / gridSize, 0.0, 1.0);
  vec3 c = (t * (gridDims - 1.0) + 0.5) / gridDims;
  c.z /= 3.0;
  vec3 e = vec3(lobe(textureLod(lightGrid, c, 0.0), n), lobe(textureLod(lightGrid, c + vec3(0.0, 0.0, 1.0 / 3.0), 0.0), n), lobe(textureLod(lightGrid, c + vec3(0.0, 0.0, 2.0 / 3.0), 0.0), n));
  return e * PI;
}
`;

const REFLECT = /* glsl */ `
#ifdef USE_ENVMAP
vec3 roomReflection(vec3 viewDir, vec3 n, float rough) {
  vec3 r = reflect(-viewDir, n);
  r = normalize(mix(r, n, pow4(rough)));
  r = transformDirectionByInverseViewMatrix(r, viewMatrix);
  if (boxed) {
    vec3 a = (boxMax - vAt) / r, b = (boxMin - vAt) / r;
    vec3 f = max(a, b);
    r = vAt + r * max(0.0, min(min(f.x, f.y), f.z)) - boxEye;
  }
  return textureLod(envMap, envMapRotation * normalize(r), roughnessToMip(rough)).rgb * envMapIntensity;
}
#endif
#ifdef HDS_THIN
void RE_Direct_Thin(const in IncidentLight light, const in vec3 p, const in vec3 n, const in vec3 v, const in vec3 cn, const in PhysicalMaterial m, inout ReflectedLight o) {
  RE_Direct_Physical(light, p, n, v, cn, m, o);
  o.directDiffuse *= 1.0 - thin * 0.5;
  o.directDiffuse += saturate(-dot(n, light.direction)) * light.color * RECIPROCAL_PI * m.diffuseColor * thin;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Thin
#endif
`;

const SURFACE = /* glsl */ `
vec4 surfDetail = vec4(0.5, 0.5, roughness, 1.0);
if (textured) {
  surfDetail = texture2D(mapDetail, vSurf);
  diffuseColor.rgb = texture2D(mapColour, vSurf).rgb;
}
`;

const NORMAL = /* glsl */ `
if (textured) {
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition);
  vec2 s0 = dFdx(vSurf), s1 = dFdy(vSurf);
  vec3 q1p = cross(q1, normal), q0p = cross(normal, q0);
  vec3 T = q1p * s0.x + q0p * s1.x, B = q1p * s0.y + q0p * s1.y;
  float det = max(dot(T, T), dot(B, B));
  if (det > 0.0) {
    vec2 bend = (surfDetail.xy * 2.0 - 1.0) * relief;
    float k = inversesqrt(det) * faceDirection;
    normal = normalize(T * (bend.x * k) + B * (bend.y * k) + normal * sqrt(max(0.04, 1.0 - dot(bend, bend))));
  }
}
`;

const LIGHT = /* glsl */ `
vec3 worldN = transformNormalByInverseViewMatrix(geometryNormal, viewMatrix);
if (gridded) {
  irradiance += gridLight(vAt, worldN);
  #ifdef HDS_THIN
    irradiance = mix(irradiance, gridLight(vAt, -worldN), thin * 0.5);
  #endif
}
#ifdef USE_ENVMAP
else irradiance += lend(getIBLIrradiance(geometryNormal));
#endif
#if defined(USE_ENVMAP) && defined(RE_IndirectSpecular)
  radiance += lend(roomReflection(geometryViewDir, geometryNormal, material.roughness));
  #ifdef USE_CLEARCOAT
    clearcoatRadiance += lend(roomReflection(geometryViewDir, geometryClearcoatNormal, material.clearcoatRoughness));
  #endif
#endif
#ifdef HDS_LEAF
  /* Leaves hide the sky from each other. */
  irradiance *= 0.6;
  radiance *= 0.25;
#endif
`;

const OCCLUDE = /* glsl */ `
reflectedLight.indirectDiffuse *= surfDetail.a;
reflectedLight.indirectSpecular *= surfDetail.a;
`;

/** Glass adds its reflections on top of what is seen through it. */
const GLASS_OUT = /* glsl */ `
{
  vec3 shine = reflectedLight.directSpecular + reflectedLight.indirectSpecular;
  vec3 body = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * opacity;
  float fres = 0.04 + 0.96 * pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0);
  gl_FragColor = vec4(shine + body, clamp(opacity + fres * (1.0 - opacity), 0.0, 1.0));
}
`;

type Patched = THREE.MeshPhysicalMaterial & { room: string; surface: Material };

/** Hands out one GPU material for each surface in each room and keeps their textures and light up to date. */
export class MaterialShop {
  private made = new Map<string, Patched>();
  private maps = new Map<string, { colour: THREE.DataTexture; detail: THREE.DataTexture; ready: boolean; users: Set<Patched> }>();
  private rooms = new Map<string, RoomLight>();
  private readonly blank = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  private readonly noGrid = new THREE.Data3DTexture(new Float32Array(12), 1, 1, 3);
  private clay = false;
  size = 512;
  anisotropy = 8;
  onChange: () => void = () => undefined;

  constructor() {
    this.blank.needsUpdate = true;
    this.noGrid.format = THREE.RGBAFormat;
    this.noGrid.type = THREE.FloatType;
    this.noGrid.needsUpdate = true;
  }

  /** Pictures still being made. */
  get pending(): number {
    let n = 0;
    for (const m of this.maps.values()) if (!m.ready) n++;
    return n;
  }

  get(project: Project, ref: MaterialRef, room: string, glow: Vec3 | null = null): THREE.MeshPhysicalMaterial {
    const m = material(ref, project);
    const key = `${ref}|${room}|${glow ? glow.map((g) => g.toPrecision(4)).join(',') : ''}|${m === project.materials[ref] ? JSON.stringify(m) : ''}`;
    let hit = this.made.get(key);
    if (!hit) {
      hit = this.make(m, room, glow);
      this.made.set(key, hit);
    }
    return hit;
  }

  private make(m: Material, room: string, glow: Vec3 | null): Patched {
    const [r, g, b] = hexToRgb(m.color).map(toLinear) as Vec3;
    const water = m.pattern === 'water';
    const glass = m.category === 'glass' && !m.metalness;
    const thin = !glass && !water && ((m.transmission ?? 0) > 0 || m.pattern === 'leaf');
    const p = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(r, g, b), roughness: Math.max(0.03, m.roughness), metalness: m.metalness, clearcoat: m.clearcoat ?? 0, clearcoatRoughness: 0.06, ior: m.ior ?? 1.5,
      sheen: m.sheen ?? 0, sheenRoughness: 0.55, sheenColor: new THREE.Color(r, g, b).lerp(new THREE.Color(1, 1, 1), 0.5), side: glass || water ? THREE.DoubleSide : thin ? THREE.DoubleSide : THREE.FrontSide,
    }) as Patched;
    p.room = room;
    p.surface = m;
    p.shadowSide = THREE.DoubleSide;
    if (glow) p.emissive.setRGB(...glow);
    p.defines = { ...p.defines };
    if (glass || water) {
      p.transparent = true;
      p.depthWrite = false;
      p.blending = THREE.CustomBlending;
      p.blendSrc = THREE.OneFactor;
      p.blendDst = THREE.OneMinusSrcAlphaFactor;
      p.defines.HDS_GLASS = '';
      const t = m.transmission ?? 0.95;
      p.opacity = water ? 0.62 : m.roughness > 0.25 ? 0.82 : Math.min(0.75, 1 - t * (0.35 + 0.65 * Math.max(r, g, b)) + 0.02);
      if (water) p.color.setRGB(0.012, 0.09, 0.12);
      else if (m.roughness <= 0.25) p.color.multiplyScalar(0.12);
    }
    if (thin) p.defines.HDS_THIN = '';
    if (m.pattern === 'leaf') p.defines.HDS_LEAF = '';
    const angle = ((m.rotation ?? 0) * Math.PI) / 180;
    const k = UNIT_PATTERNS.has(m.pattern) ? 1 : 1 / (m.scale || 1);
    const uniforms = {
      uvSpin: { value: new THREE.Vector3(k, Math.cos(angle), Math.sin(angle)) },
      mapColour: { value: this.blank as THREE.Texture }, mapDetail: { value: this.blank as THREE.Texture },
      relief: { value: water ? 0.35 : 1 }, thin: { value: m.pattern === 'leaf' ? 0.4 : (m.transmission ?? 0) },
      lightGrid: { value: this.noGrid }, gridMin: { value: new THREE.Vector3() }, gridSize: { value: new THREE.Vector3(1, 1, 1) }, gridDims: { value: new THREE.Vector3(1, 1, 1) },
      boxMin: { value: new THREE.Vector3() }, boxMax: { value: new THREE.Vector3() }, boxEye: { value: new THREE.Vector3() }, ambient: { value: 1 }, borrowed: { value: 0 },
      textured: { value: false }, gridded: { value: false }, boxed: { value: false },
    };
    p.userData.uniforms = uniforms;
    p.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${VERTEX_HEAD}`)
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvSurf = vec2(uv.x * uvSpin.y - uv.y * uvSpin.z, uv.x * uvSpin.z + uv.y * uvSpin.y) * uvSpin.x;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${HEAD}`)
        .replace('#include <map_fragment>', SURFACE)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = max(0.03, surfDetail.z);')
        .replace('#include <normal_fragment_maps>', NORMAL)
        .replace('#include <emissivemap_fragment>', 'if (textured) totalEmissiveRadiance *= diffuseColor.rgb;')
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${REFLECT}`)
        .replace('#include <lights_fragment_maps>', LIGHT)
        .replace('#include <aomap_fragment>', OCCLUDE)
        .replace('#include <opaque_fragment>', `#ifdef HDS_GLASS\n${GLASS_OUT}\n#else\n#include <opaque_fragment>\n#endif`);
    };
    p.customProgramCacheKey = () => 'hds';
    if (!this.clay) this.dress(p);
    this.light(p);
    return p;
  }

  private coming: Promise<unknown> = Promise.resolve();

  private dress(p: Patched): void {
    const m = p.surface;
    if (!hasTexture(m) || (m.category === 'glass' && !m.metalness)) return;
    const key = textureKey(m);
    let t = this.maps.get(key);
    if (!t) {
      const fresh = { colour: this.blank, detail: this.blank, ready: false, users: new Set<Patched>() };
      t = fresh;
      this.maps.set(key, fresh);
      this.coming = Promise.all([this.coming, textureFor(m, this.size).then(
        (set) => {
          fresh.colour = this.upload(set.color, set, THREE.SRGBColorSpace);
          fresh.detail = this.upload(set.detail, set, THREE.NoColorSpace);
          fresh.ready = true;
          for (const u of fresh.users) this.hang(u, fresh);
          this.onChange();
        },
        () => {
          fresh.ready = true;
        },
      )]);
    }
    t.users.add(p);
    if (t.ready) this.hang(p, t);
  }

  private hang(p: Patched, t: { colour: THREE.Texture; detail: THREE.Texture }): void {
    if (t.colour === this.blank) return;
    const u = p.userData.uniforms as Record<string, { value: unknown }>;
    u.mapColour!.value = t.colour;
    u.mapDetail!.value = t.detail;
    u.textured!.value = p.surface.pattern !== 'water';
  }

  private upload(data: Uint8ClampedArray, set: TextureSet, space: THREE.ColorSpace): THREE.DataTexture {
    const t = new THREE.DataTexture(new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength), set.size, set.size, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = this.anisotropy;
    t.colorSpace = space;
    t.needsUpdate = true;
    return t;
  }

  /** New light for some rooms. Rooms that are not mentioned keep theirs. */
  setLight(rooms: ReadonlyMap<string, RoomLight>): void {
    for (const [k, r] of rooms) {
      const old = this.rooms.get(k);
      if (old && !old.lent && old.volume !== r.volume) old.volume?.dispose();
      if (old && !old.lent && old.env !== r.env && k !== '') old.env?.dispose();
      this.rooms.set(k, r);
    }
    // Rooms without light of their own borrow from outside, so they follow when that changes.
    for (const p of this.made.values()) if (rooms.has(p.room) || (rooms.has('') && !this.rooms.has(p.room))) this.light(p);
  }

  /** Drops the light of every room, for when another house comes up. The sky lights it until its own light is known. */
  forget(sky: THREE.Texture | null): void {
    for (const [k, r] of this.rooms) {
      r.volume?.dispose();
      if (k !== '') r.env?.dispose();
    }
    this.rooms.clear();
    this.rooms.set('', { volume: null, min: new THREE.Vector3(), size: new THREE.Vector3(1, 1, 1), dims: new THREE.Vector3(1, 1, 1), env: sky, box: null, eye: new THREE.Vector3() });
    for (const p of this.made.values()) this.light(p);
  }

  roomLight(room: string): RoomLight | undefined {
    return this.rooms.get(room);
  }

  private light(p: Patched): void {
    const out = this.rooms.get('');
    const r = this.rooms.get(p.room) ?? out;
    const u = p.userData.uniforms as Record<string, { value: unknown }>;
    const mirrored = Boolean(p.envMap);
    p.envMap = r?.env ?? out?.env ?? null;
    // A room whose surroundings have not been worked out yet gets a little of the sky.
    const lent = p.room !== '' && !this.rooms.get(p.room)?.env;
    (u.ambient as { value: number }).value = lent ? 0.06 : 1;
    (u.borrowed as { value: number }).value = lent ? 1 : 0;
    // The grid around the house knows nothing about the inside of a room.
    const grid = r?.volume && (r !== out || p.room === '') ? r.volume : null;
    u.gridded!.value = grid !== null;
    u.lightGrid!.value = grid ?? this.noGrid;
    if (r && grid) {
      u.gridMin!.value = r.min;
      u.gridSize!.value = r.size;
      u.gridDims!.value = r.dims;
    }
    u.boxed!.value = Boolean(r?.box && r.env);
    if (r?.box && r.env) {
      u.boxMin!.value = r.box.min;
      u.boxMax!.value = r.box.max;
      u.boxEye!.value = r.eye;
    }
    if (mirrored !== Boolean(p.envMap)) p.needsUpdate = true;
  }

  /** Changes the size of surface pictures and makes them again. */
  resize(size: number): void {
    if (size === this.size) return;
    this.size = size;
    for (const t of this.maps.values()) {
      t.colour.dispose();
      t.detail.dispose();
    }
    this.maps.clear();
    for (const p of this.made.values()) this.dress(p);
  }

  /** Resolves when the pictures of all surfaces are there. */
  async ready(): Promise<void> {
    for (let last: unknown = null; last !== this.coming; ) await (last = this.coming);
  }

  /** Throws away materials that nothing uses any more. */
  sweep(used: ReadonlySet<THREE.Material>): void {
    for (const [k, p] of this.made) {
      if (used.has(p)) continue;
      p.dispose();
      this.made.delete(k);
      for (const t of this.maps.values()) t.users.delete(p);
    }
    for (const [k, t] of this.maps) {
      if (t.users.size || !t.ready) continue;
      if (t.colour !== this.blank) t.colour.dispose();
      if (t.detail !== this.blank) t.detail.dispose();
      this.maps.delete(k);
    }
  }
}
