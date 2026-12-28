import { type Packet, type Track, writeMp4 } from '@/render/mp4';

/** Bits a second that keep a slow camera move clean. */
export const bitrate = (width: number, height: number, fps: number): number => Math.round(16e6 * ((width * height * fps) / (1920 * 1080 * 30)) ** 0.75);

/** Ways to compress a film, best liked by players first. */
function ways(width: number, height: number, fps: number): string[] {
  const load = width * height * fps;
  const level = load <= 1920 * 1088 * 30 && width * height <= 1920 * 1088 ? '28' : load <= 1920 * 1088 * 60 ? '32' : load <= 3840 * 2176 * 30 ? '33' : '34';
  return [`avc1.6400${level}`, `avc1.4d00${level}`, `avc1.42e0${level}`, 'vp09.00.51.08', 'vp09.00.61.08'];
}

/** The settings with which this computer can compress films of a size, or null. */
export async function encoderFor(width: number, height: number, fps: number): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const codec of ways(width, height, fps)) {
    const config: VideoEncoderConfig = { codec, width, height, framerate: fps, bitrate: bitrate(width, height, fps), latencyMode: 'quality', ...(codec.startsWith('avc') ? { avc: { format: 'avc' as const } } : {}) };
    const ok = await VideoEncoder.isConfigSupported(config).catch(() => null);
    if (ok?.supported) return config;
  }
  return null;
}

const PACK = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D picture;
out vec4 result;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
void main() {
  ivec2 size = textureSize(picture, 0);
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 four;
  if (at.y < size.y) {
    for (int i = 0; i < 4; i++) four[i] = (16.0 + 219.0 * dot(texelFetch(picture, ivec2(at.x * 4 + i, at.y), 0).rgb, LUMA)) / 255.0;
    result = four;
    return;
  }
  // Below the brightness, both colours in turn, each for two by two pixels.
  for (int i = 0; i < 2; i++) {
    vec2 p = vec2(float((at.x * 2 + i) * 2), float((at.y - size.y) * 2 + 1));
    vec3 c = 0.5 * (texture(picture, p / vec2(size)).rgb + texture(picture, (p + vec2(1.0, 0.0)) / vec2(size)).rgb);
    float y = dot(c, LUMA);
    four[i * 2] = (128.0 + 224.0 * (c.b - y) / 1.8556) / 255.0;
    four[i * 2 + 1] = (128.0 + 224.0 * (c.r - y) / 1.5748) / 255.0;
  }
  result = four;
}`;

/**
 * Turns pictures into the brightness and colour planes of video, in the range that television uses.
 * Encoders would do it as well, but each in its own way, and players then show some films too dark or too pale.
 */
class Planes {
  private readonly gl: WebGL2RenderingContext;

  constructor(private readonly width: number, private readonly height: number) {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2', { powerPreference: 'high-performance' });
    if (!gl) throw new Error('The colours of the film could not be worked out');
    this.gl = gl;
    const program = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, '#version 300 es\nvoid main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }'], [gl.FRAGMENT_SHADER, PACK]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'The colours of the film could not be worked out');
    gl.useProgram(program);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    const [w, h] = [width / 4, height * 1.5];
    const buffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, buffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer);
    gl.viewport(0, 0, w, h);
  }

  frame(picture: OffscreenCanvas, timestamp: number, duration: number): VideoFrame {
    const { gl, width: w, height: h } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const data = new Uint8Array(w * h * 1.5);
    gl.readPixels(0, 0, w / 4, h * 1.5, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return new VideoFrame(data, {
      format: 'NV12', codedWidth: w, codedHeight: h, timestamp, duration, layout: [{ offset: 0, stride: w }, { offset: w * h, stride: w }],
      colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false },
    });
  }

  close(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

/** Compresses frames as they come and puts them into an MP4 file. */
export class Recorder {
  private readonly packets: Packet[] = [];
  private description: Uint8Array | undefined;
  private trouble: Error | null = null;
  private readonly encoder: VideoEncoder;
  private readonly planes: Planes;
  private count = 0;

  /** Width in whole fours, height in whole twos. */
  constructor(private readonly config: VideoEncoderConfig, private readonly fps: number) {
    this.planes = new Planes(config.width, config.height);
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        const bytes = new Uint8Array(chunk.byteLength);
        chunk.copyTo(bytes);
        this.packets.push({ bytes, at: Math.round((chunk.timestamp * fps) / 1e6), key: chunk.type === 'key' });
        const d = meta?.decoderConfig?.description;
        if (d) this.description = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) as ArrayBuffer) : new Uint8Array(d.slice(0) as ArrayBuffer);
      },
      error: (e) => { this.trouble = e; },
    });
    this.encoder.configure(config);
  }

  get bytes(): number {
    return this.packets.reduce((s, p) => s + p.bytes.length, 0);
  }

  async add(picture: OffscreenCanvas): Promise<void> {
    if (this.trouble) throw this.trouble;
    const frame = this.planes.frame(picture, Math.round((this.count * 1e6) / this.fps), Math.round(1e6 / this.fps));
    // A frame that needs no others every two seconds, so that players can jump about.
    this.encoder.encode(frame, { keyFrame: this.count % Math.round(this.fps * 2) === 0 });
    frame.close();
    this.count++;
    while (this.encoder.encodeQueueSize > 4 && !this.trouble) await new Promise((r) => { this.encoder.addEventListener('dequeue', r, { once: true }); setTimeout(r, 250); });
  }

  async finish(): Promise<Uint8Array<ArrayBuffer>> {
    await this.encoder.flush();
    if (this.trouble) throw this.trouble;
    this.encoder.close();
    const { codec, width, height } = this.config;
    return writeMp4({ codec, width, height, fps: this.fps, description: this.description } satisfies Track, this.packets);
  }

  drop(): void {
    this.planes.close();
    if (this.encoder.state !== 'closed') this.encoder.close();
  }
}
