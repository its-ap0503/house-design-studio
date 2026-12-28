/* Writes an MP4 file around frames that the browser has compressed. One picture track, everything about it at the front, so that players can start at once. */

export interface Packet {
  bytes: Uint8Array;
  /** Frame number at which it is shown. */
  at: number;
  /** Can be shown without the frames before it. */
  key: boolean;
}

export interface Track {
  /** As given to the encoder, such as `avc1.640028` or `vp09.00.51.08`. */
  codec: string;
  width: number;
  height: number;
  fps: number;
  /** What the encoder says about the stream (`avcC` for H.264). */
  description?: Uint8Array;
}

const text = (s: string): Uint8Array => new TextEncoder().encode(s);
const u8 = (...n: number[]): Uint8Array => Uint8Array.from(n);
const u16 = (...n: number[]): Uint8Array => u8(...n.flatMap((x) => [(x >> 8) & 255, x & 255]));
const u32 = (...n: number[]): Uint8Array => u8(...n.flatMap((x) => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]));

function join(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const box = (name: string, ...parts: Uint8Array[]): Uint8Array => {
  const body = join(parts);
  return join([u32(body.length + 8), text(name), body]);
};
const full = (name: string, version: number, flags: number, ...parts: Uint8Array[]): Uint8Array => box(name, u32(((version << 24) | flags) >>> 0), ...parts);

const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

/** Numbers that repeat are written once with how often they come. */
function runs(list: readonly number[]): [number, number][] {
  const out: [number, number][] = [];
  for (const n of list) {
    const last = out.at(-1);
    if (last?.[1] === n) last[0]++;
    else out.push([1, n]);
  }
  return out;
}

function sample(t: Track): Uint8Array {
  const head = join([u8(0, 0, 0, 0, 0, 0), u16(1), new Uint8Array(16), u16(t.width, t.height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24), u16(0xffff)]);
  // Colours as on an ordinary screen: Rec. 709, not full range.
  const colour = box('colr', text('nclx'), u16(1, 1, 1), u8(0));
  if (t.codec.startsWith('avc')) return box('avc1', head, box('avcC', t.description!), colour);
  const [, profile = '0', level = '51', depth = '8'] = t.codec.split('.');
  return box('vp09', head, full('vpcC', 1, 0, u8(Number(profile), Number(level), (Number(depth) << 4) | (1 << 1), 1, 1, 1), u16(0)), colour);
}

/** Puts the packets, in the order the encoder gave them, into a file. */
export function writeMp4(t: Track, packets: readonly Packet[]): Uint8Array<ArrayBuffer> {
  // Ticks a frame, so that 23.976 and its like come out exactly.
  const tick = 1000;
  const scale = Math.round(t.fps * tick);
  const n = packets.length;
  const length = n * tick;
  const late = packets.map((p, i) => (p.at - i) * tick);
  const size = packets.reduce((s, p) => s + p.bytes.length, 0);
  const ftyp = box('ftyp', text('isom'), u32(512), text('isomiso6mp41'));
  // One chunk holds everything. Its place is known once the front matter has been written, which is always as long.
  const moov = (at: number): Uint8Array => {
    const table = [
      full('stsd', 0, 0, u32(1), sample(t)),
      full('stts', 0, 0, u32(1, n, tick)),
      ...(late.some(Boolean) ? [full('ctts', 1, 0, u32(runs(late).length, ...runs(late).flat()))] : []),
      ...(packets.every((p) => p.key) ? [] : [full('stss', 0, 0, u32(packets.filter((p) => p.key).length, ...packets.flatMap((p, i) => (p.key ? [i + 1] : []))))]),
      full('stsc', 0, 0, u32(1, 1, n, 1)),
      full('stsz', 0, 0, u32(0, n), join(packets.map((p) => u32(p.bytes.length)))),
      full('stco', 0, 0, u32(1, at)),
    ];
    const media = box('mdia',
      full('mdhd', 0, 0, u32(0, 0, scale, length), u16(0x55c4, 0)),
      full('hdlr', 0, 0, u32(0), text('vide'), new Uint8Array(12), text('Pictures\0')),
      box('minf', full('vmhd', 0, 1, new Uint8Array(8)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), box('stbl', ...table)));
    return box('moov',
      full('mvhd', 0, 0, u32(0, 0, scale, length, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(2)),
      box('trak', full('tkhd', 0, 3, u32(0, 0, 1, 0, length), new Uint8Array(8), u16(0, 0, 0, 0), MATRIX, u32(t.width * 65536, t.height * 65536)), media));
  };
  const front = ftyp.length + moov(0).length;
  return join([ftyp, moov(front + 8), u32(size + 8), text('mdat'), ...packets.map((p) => p.bytes)]);
}
