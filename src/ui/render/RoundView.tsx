import { useEffect, useRef } from 'react';

const VERTEX = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1, -1), vec2(3, -1), vec2(-1, 3));
out vec2 at;
void main() { at = P[gl_VertexID]; gl_Position = vec4(at, 0, 1); }`;

const FRAGMENT = `#version 300 es
precision highp float;
in vec2 at;
uniform sampler2D picture;
uniform vec2 turn, size;
out vec4 colour;
void main() {
  vec3 d = normalize(vec3(at * size, -1.0));
  float c = cos(turn.y), s = sin(turn.y);
  d = vec3(d.x, d.y * c - d.z * s, d.y * s + d.z * c);
  float yaw = atan(d.x, -d.z) + turn.x;
  // The seam at the back would blur into a line if the hardware picked the level of detail there.
  colour = textureLod(picture, vec2(fract(0.5 + yaw / 6.2831853), 0.5 - asin(clamp(d.y, -1.0, 1.0)) / 3.14159265), 0.0);
}`;

/** Lets people look about in a picture of everything around. */
export function RoundView({ image, label }: { image: ImageBitmap; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const look = useRef({ yaw: 0, pitch: 0, fov: 75 });
  const draw = useRef<() => void>(() => undefined);
  useEffect(() => {
    const c = canvas.current!;
    const gl = c.getContext('webgl2', { antialias: false })!;
    const program = gl.createProgram()!;
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, text);
      gl.compileShader(s);
      gl.attachShader(program, s);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    const most = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    let source: ImageBitmap | OffscreenCanvas = image;
    if (image.width > most) {
      source = new OffscreenCanvas(most, most / 2);
      source.getContext('2d')!.drawImage(image, 0, 0, most, most / 2);
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    let raf = 0;
    const paint = (): void => {
      raf = 0;
      const { yaw, pitch, fov } = look.current;
      const k = Math.tan((fov * Math.PI) / 360);
      gl.viewport(0, 0, c.width, c.height);
      gl.uniform2f(gl.getUniformLocation(program, 'turn'), yaw, pitch);
      gl.uniform2f(gl.getUniformLocation(program, 'size'), (k * c.width) / c.height, k);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    draw.current = () => { raf ||= requestAnimationFrame(paint); };
    const watch = new ResizeObserver(() => {
      c.width = Math.max(2, Math.round(c.clientWidth * devicePixelRatio));
      c.height = Math.max(2, Math.round(c.clientHeight * devicePixelRatio));
      paint();
    });
    watch.observe(c);
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      look.current.fov = Math.min(100, Math.max(25, look.current.fov * Math.exp(e.deltaY * 0.0008)));
      draw.current();
    };
    c.addEventListener('wheel', wheel, { passive: false });
    return () => {
      cancelAnimationFrame(raf);
      watch.disconnect();
      c.removeEventListener('wheel', wheel);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
    };
  }, [image]);
  const turn = (dx: number, dy: number): void => {
    const l = look.current;
    l.yaw -= dx;
    l.pitch = Math.min(1.5, Math.max(-1.5, l.pitch + dy));
    draw.current();
  };
  const from = useRef<{ x: number; y: number } | null>(null);
  return (
    <canvas ref={canvas} className="round-view" tabIndex={0} role="img" aria-label={`${label}. Drag or use the arrow keys to look about.`}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); from.current = { x: e.clientX, y: e.clientY }; }}
      onPointerMove={(e) => {
        if (!from.current) return;
        const k = (look.current.fov * Math.PI) / 180 / e.currentTarget.clientHeight;
        turn((e.clientX - from.current.x) * k, (e.clientY - from.current.y) * k);
        from.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={() => { from.current = null; }} onPointerCancel={() => { from.current = null; }}
      onKeyDown={(e) => { const k = { ArrowLeft: [0.08, 0], ArrowRight: [-0.08, 0], ArrowUp: [0, 0.08], ArrowDown: [0, -0.08] }[e.key]; if (k) { e.preventDefault(); turn(k[0]!, k[1]!); } }} />
  );
}
