import * as THREE from 'three';

const VERTEX = /* glsl */ `
varying vec2 at;
void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
quad.frustumCulled = false;
const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

export function pass(fragment: string, uniforms: Record<string, THREE.IUniform>): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: fragment, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
}

export function runPass(r: THREE.WebGLRenderer, m: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
  quad.material = m;
  r.setRenderTarget(target);
  r.render(quad, flat);
}

/** Soft shade in corners, worked out from depth alone. */
export const occlusionPass = (): THREE.ShaderMaterial =>
  pass(
    /* glsl */ `
varying vec2 at;
uniform sampler2D depth;
uniform mat4 unproject;
uniform vec2 texel;
uniform float scale;
vec3 pos(vec2 q) { vec4 p = unproject * vec4(vec3(q, texture2D(depth, q).x) * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
void main() {
  float d = texture2D(depth, at).x;
  if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = pos(at);
  vec3 r = pos(at + vec2(texel.x, 0.0)) - p, l = p - pos(at - vec2(texel.x, 0.0));
  vec3 u = pos(at + vec2(0.0, texel.y)) - p, b = p - pos(at - vec2(0.0, texel.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  const float R = 0.45;
  float px = min(0.12, R * scale / -p.z);
  ivec2 c = ivec2(gl_FragCoord.xy) & 3;
  float turn = float((c.x * 5 + c.y * 9) & 15) / 16.0;
  float sum = 0.0;
  for (int i = 0; i < 12; i++) {
    float k = (float(i) + 0.5 + turn * 0.5) / 12.0;
    float a = (float(i) * 2.39996) + turn * 6.28318;
    vec2 q = at + vec2(cos(a) * texel.x / texel.y, sin(a)) * k * px;
    vec3 v = pos(q) - p;
    float vv = dot(v, v), vn = dot(v, n) - 0.012 + p.z * 0.0008;
    float f = max(0.0, 1.0 - vv / (R * R));
    sum += f * f * max(0.0, vn / sqrt(vv + 1e-4));
  }
  gl_FragColor = vec4(clamp(1.0 - sum * 1.9 / 12.0, 0.0, 1.0));
}`,
    { depth: { value: null }, unproject: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, scale: { value: 1 } },
  );

/** Develops the picture: exposure, corner shade, film-like tone curve, outlines of what is selected. */
export const finalPass = (): THREE.ShaderMaterial =>
  pass(
    /* glsl */ `
varying vec2 at;
uniform sampler2D light, shade, mask, photo;
uniform vec2 texel, shadeTexel, maskTexel;
uniform float exposure, shadeAmount, photoMix, vignette, seed, plain;
uniform vec3 tone, tint;
uniform vec3 pickColour, hoverColour;

float curve(float x) {
  float x2 = x * x, x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
vec3 develop(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = clamp((log2(max(c, vec3(1e-10))) + 12.47393) / 16.5, 0.0, 1.0);
  c = vec3(curve(c.x), curve(c.y), curve(c.z));
  c = pow(max(c * tone.x, vec3(0.0)), vec3(tone.y));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = l + (c - l) * tone.z;
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  return clamp(c, 0.0, 1.0);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + seed) * 43758.5453); }
void main() {
  vec4 raster = texture2D(light, at);
  vec3 c = raster.rgb;
  if (shadeAmount > 0.0) {
    float a = 0.0;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) a += texture2D(shade, at + (vec2(float(x), float(y)) - 1.5) * shadeTexel).x;
    c *= mix(1.0, a / 16.0, shadeAmount);
  }
  if (photoMix > 0.0) c = mix(c, texture2D(photo, at).rgb, photoMix);
  vec2 v = at * 2.0 - 1.0;
  c = develop(c * tint * exposure * (1.0 - vignette * 0.35 * pow(dot(v, v) * 0.5, 1.4)));
  c += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  float alpha = plain > 0.5 ? raster.a : 1.0;
  if (pickColour.x >= 0.0) {
    vec2 inside = texture2D(mask, at).xy;
    vec2 near = vec2(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 0.5235988;
      near = max(near, texture2D(mask, at + vec2(cos(a), sin(a)) * maskTexel * 2.0).xy);
    }
    vec2 edge = clamp(near - inside, 0.0, 1.0);
    c = mix(c, hoverColour, max(edge.y * 0.85, 0.0));
    c = mix(c, pickColour, max(edge.x, inside.x * 0.09));
  }
  gl_FragColor = vec4(c, alpha);
}`,
    {
      light: { value: null }, shade: { value: null }, mask: { value: null }, photo: { value: null }, texel: { value: new THREE.Vector2() }, shadeTexel: { value: new THREE.Vector2() }, maskTexel: { value: new THREE.Vector2() },
      exposure: { value: 1 }, shadeAmount: { value: 0 }, photoMix: { value: 0 }, vignette: { value: 0.3 }, seed: { value: 0 }, plain: { value: 0 }, tone: { value: new THREE.Vector3(1, 1.12, 1.12) }, tint: { value: new THREE.Vector3(1, 1, 1) },
      pickColour: { value: new THREE.Color(0xf07a1c) }, hoverColour: { value: new THREE.Color(0xffffff) },
    },
  );

/** Shrinks the picture so that its brightness can be read back cheaply. */
export const meterPass = (): THREE.ShaderMaterial =>
  pass(
    /* glsl */ `
varying vec2 at;
uniform sampler2D light;
uniform vec2 cell;
void main() {
  vec3 s = vec3(0.0);
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) s += min(texture2D(light, at + (vec2(float(x), float(y)) - 1.5) * 0.25 * cell).rgb, vec3(5e3));
  gl_FragColor = vec4(s / 16.0, 1.0);
}`,
    { light: { value: null }, cell: { value: new THREE.Vector2() } },
  );
