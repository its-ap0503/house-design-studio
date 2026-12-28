import * as THREE from 'three';
import type { CameraView } from '@/model/types';
import type { LiveView } from './live';

const EYE = 1.6;

/** What a view must offer to be moved around in. */
export type Viewer = Pick<LiveView, 'camera' | 'canvas' | 'onFrame' | 'moved' | 'invalidate' | 'cast' | 'cut'>;

/** Moves the camera: turning round a point, sliding, zooming to the cursor, flying and walking. */
export class Navigator {
  mode: 'orbit' | 'walk' = 'orbit';
  /** Point the camera turns round. */
  readonly target = new THREE.Vector3(6, 1.5, -8);
  private yaw = 0.7;
  private pitch = 0.45;
  private distance = 24;
  private readonly keys = new Set<string>();
  private readonly speed = new THREE.Vector3();
  private flight: { from: Pose; to: Pose; t: number; time: number; done?: () => void } | null = null;
  private feet = 0;
  /** Height of the eyes over the floor when walking. */
  eye = EYE;
  onLevel: (y: number) => void = () => undefined;

  constructor(private readonly live: Viewer) {
    live.onFrame = (dt) => this.step(dt);
    this.apply();
  }

  /** Reads the camera's place from yaw, pitch and distance. */
  private apply(): void {
    const c = this.live.camera;
    const dir = new THREE.Vector3(Math.cos(this.pitch) * Math.sin(this.yaw), Math.sin(this.pitch), Math.cos(this.pitch) * Math.cos(this.yaw));
    if (this.mode === 'orbit') c.position.copy(this.target).addScaledVector(dir, this.distance);
    else this.target.copy(c.position).addScaledVector(dir, -this.distance);
    c.near = this.mode === 'walk' ? 0.05 : Math.max(0.05, Math.min(0.6, this.distance * 0.012));
    c.updateProjectionMatrix();
    c.lookAt(this.target);
    this.live.moved();
  }

  /** Aims the camera at a view that was saved or worked out elsewhere. */
  set(v: Pick<CameraView, 'position' | 'target'> & { fov?: number }): void {
    const p = new THREE.Vector3(...v.position);
    const t = new THREE.Vector3(...v.target);
    const d = p.clone().sub(t);
    this.distance = Math.max(0.3, d.length());
    this.pitch = Math.asin(THREE.MathUtils.clamp(d.y / this.distance, -1, 1));
    this.yaw = Math.atan2(d.x, d.z);
    this.target.copy(t);
    this.live.camera.position.copy(p);
    if (v.fov) this.live.camera.fov = v.fov;
    this.apply();
  }

  /** Glides to a view. */
  fly(v: Pick<CameraView, 'position' | 'target'> & { fov?: number }, time = 0.7, done?: () => void): void {
    const from = this.pose();
    const p = new THREE.Vector3(...v.position);
    const t = new THREE.Vector3(...v.target);
    const d = p.clone().sub(t);
    const distance = Math.max(0.3, d.length());
    let yaw = Math.atan2(d.x, d.z);
    while (yaw - from.yaw > Math.PI) yaw -= Math.PI * 2;
    while (yaw - from.yaw < -Math.PI) yaw += Math.PI * 2;
    this.flight = { from, to: { position: p, target: t, distance, yaw, pitch: Math.asin(d.y / distance), fov: v.fov ?? from.fov }, t: 0, time, done };
    this.live.invalidate();
  }

  private pose(): Pose {
    return { position: this.live.camera.position.clone(), target: this.target.clone(), distance: this.distance, yaw: this.yaw, pitch: this.pitch, fov: this.live.camera.fov };
  }

  /** Shows a box from the current direction, or from a good one. */
  frame(box: THREE.Box3, opts: { yaw?: number; pitch?: number; fast?: boolean } = {}): void {
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    const cam = this.live.camera;
    const half = Math.atan(Math.tan((cam.fov * Math.PI) / 360) * Math.min(1, cam.aspect));
    const dist = Math.max(1.2, (r / Math.sin(half)) * 0.92);
    const yaw = opts.yaw ?? this.yaw;
    const pitch = opts.pitch ?? this.pitch;
    const dir = new THREE.Vector3(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw));
    const p = c.clone().addScaledVector(dir, dist);
    const v = { position: p.toArray() as [number, number, number], target: c.toArray() as [number, number, number] };
    if (opts.fast) this.set(v);
    else this.fly(v);
  }

  orbit(dx: number, dy: number): void {
    this.flight = null;
    const k = this.mode === 'walk' ? -0.0028 : 0.0055;
    this.yaw -= dx * k;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dy * k, this.mode === 'walk' ? -1.35 : -0.25, 1.53);
    this.apply();
  }

  pan(dx: number, dy: number): void {
    this.flight = null;
    const c = this.live.camera;
    const k = (2 * this.distance * Math.tan((c.fov * Math.PI) / 360)) / Math.max(1, this.live.canvas.clientHeight);
    const right = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 1);
    const move = right.multiplyScalar(-dx * k).addScaledVector(up, dy * k);
    if (this.mode === 'walk') return;
    this.target.add(move);
    this.target.y = Math.max(-0.5, this.target.y);
    this.apply();
  }

  /** Walking: moves the camera sideways and up or down without turning it, to set up a picture. */
  slide(dx: number, dy: number): void {
    if (this.mode !== 'walk') return this.pan(dx, dy);
    this.flight = null;
    const c = this.live.camera;
    const k = (5 * Math.tan((c.fov * Math.PI) / 360)) / Math.max(1, this.live.canvas.clientHeight);
    c.position.addScaledVector(new THREE.Vector3().setFromMatrixColumn(c.matrixWorld, 0).setY(0), -dx * k);
    this.raise(this.eye + dy * k);
  }

  /** Sets how high the camera is over the floor it walks on. */
  raise(eye: number): void {
    this.eye = THREE.MathUtils.clamp(eye, 0.15, 6);
    this.live.camera.position.y = this.feet + this.eye;
    this.apply();
  }

  /** Changes the lens without moving. */
  zoomTo(fov: number): void {
    this.flight = null;
    this.live.camera.fov = fov;
    this.apply();
  }

  zoom(delta: number, at: THREE.Vector3 | null): void {
    this.flight = null;
    if (this.mode === 'walk') {
      const c = this.live.camera;
      c.fov = THREE.MathUtils.clamp(c.fov * Math.exp(delta * 0.0006), 28, 95);
      this.apply();
      return;
    }
    const k = Math.exp(delta * 0.0011);
    const next = THREE.MathUtils.clamp(this.distance * k, 0.4, 260);
    const f = next / this.distance;
    // Zoom towards what is under the cursor, not the middle of the screen.
    if (at && f < 1) this.target.lerp(at, (1 - f) * 0.9);
    this.distance = next;
    this.apply();
  }

  key(code: string, down: boolean): boolean {
    if (!MOVES.has(code)) return false;
    if (down) this.keys.add(code);
    else this.keys.delete(code);
    this.live.invalidate();
    return true;
  }

  releaseKeys(): void {
    this.keys.clear();
  }

  /** Ends a glide that is under way. */
  halt(): void {
    this.flight = null;
  }

  /** On foot: walks up to a spot that was pointed at, stopping short of walls. */
  goTo(at: THREE.Vector3, normal: THREE.Vector3): void {
    if (this.mode !== 'walk') return;
    const from = this.live.camera.position;
    const spot = at.clone().addScaledVector(normal, Math.abs(normal.y) > 0.6 ? 0 : 0.9);
    const down = this.live.cast(new THREE.Ray(new THREE.Vector3(spot.x, spot.y + 0.4, spot.z), new THREE.Vector3(0, -1, 0)), { max: 8 });
    this.feet = down ? down.point[1] : this.feet;
    const to = new THREE.Vector3(spot.x, this.feet + this.eye, spot.z);
    const dir = this.live.camera.getWorldDirection(new THREE.Vector3());
    const t = to.clone().addScaledVector(dir, this.distance);
    this.fly({ position: to.toArray() as [number, number, number], target: t.toArray() as [number, number, number] }, Math.min(1.4, 0.35 + from.distanceTo(to) * 0.12), () => this.onLevel(this.feet));
  }

  /** Starts walking at a spot, looking the way the camera already faces. */
  walk(at: THREE.Vector3, floor: number): void {
    const c = this.live.camera;
    const dir = c.getWorldDirection(new THREE.Vector3());
    this.mode = 'walk';
    this.feet = floor;
    this.eye = EYE;
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = 0.04;
    this.distance = 3;
    c.fov = 68;
    c.position.set(at.x, floor + EYE, at.z);
    this.apply();
    this.live.cut();
  }

  stopWalking(): void {
    if (this.mode !== 'walk') return;
    this.mode = 'orbit';
    this.live.camera.fov = 50;
    this.apply();
  }

  private step(dt: number): boolean {
    if (this.flight) {
      const f = this.flight;
      f.t = Math.min(1, f.t + dt / f.time);
      const k = f.t < 0.5 ? 4 * f.t ** 3 : 1 - (-2 * f.t + 2) ** 3 / 2;
      this.target.lerpVectors(f.from.target, f.to.target, k);
      this.distance = f.from.distance * (f.to.distance / f.from.distance) ** k;
      this.yaw = f.from.yaw + (f.to.yaw - f.from.yaw) * k;
      this.pitch = f.from.pitch + (f.to.pitch - f.from.pitch) * k;
      this.live.camera.fov = f.from.fov + (f.to.fov - f.from.fov) * k;
      if (this.mode === 'walk') this.live.camera.position.lerpVectors(f.from.position, f.to.position, k);
      this.apply();
      if (f.t < 1) return true;
      this.flight = null;
      f.done?.();
      return true;
    }
    const want = new THREE.Vector3(
      Number(this.keys.has('KeyD') || this.keys.has('ArrowRight')) - Number(this.keys.has('KeyA') || this.keys.has('ArrowLeft')),
      Number(this.keys.has('KeyE')) - Number(this.keys.has('KeyQ')),
      Number(this.keys.has('KeyS') || this.keys.has('ArrowDown')) - Number(this.keys.has('KeyW') || this.keys.has('ArrowUp')),
    );
    const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 2.4 : 1;
    const pace = (this.mode === 'walk' ? 1.9 : Math.max(2, this.distance * 0.55)) * fast;
    this.speed.lerp(want.multiplyScalar(pace), Math.min(1, dt * 10));
    if (this.speed.lengthSq() < 1e-4) {
      this.speed.set(0, 0, 0);
      return false;
    }
    const s = Math.sin(this.yaw);
    const c = Math.cos(this.yaw);
    const move = new THREE.Vector3(this.speed.x * c + this.speed.z * s, this.mode === 'walk' ? 0 : this.speed.y, this.speed.z * c - this.speed.x * s).multiplyScalar(dt);
    if (this.mode === 'orbit') {
      this.target.add(move);
      this.target.y = Math.max(-0.5, this.target.y);
    } else this.stride(move, dt);
    this.apply();
    return true;
  }

  /** One pace on foot: stops at walls and furniture, climbs stairs, passes through doors. */
  private stride(move: THREE.Vector3, dt: number): void {
    const p = this.live.camera.position;
    const skip = (d: { cls: string; entityId: string | null }) => d.cls === 'opening' && this.isDoor(d.entityId);
    for (const axis of [new THREE.Vector3(move.x, 0, 0), new THREE.Vector3(0, 0, move.z)]) {
      const l = axis.length();
      if (l < 1e-5) continue;
      const dir = axis.clone().divideScalar(l);
      let free = l;
      for (const h of [0.45, 1.2]) {
        const hit = this.live.cast(new THREE.Ray(new THREE.Vector3(p.x, this.feet + h, p.z), dir), { max: l + 0.28, skip, glass: true });
        if (hit) free = Math.min(free, Math.max(0, hit.distance - 0.28));
      }
      p.addScaledVector(dir, free);
    }
    const ground = this.live.cast(new THREE.Ray(new THREE.Vector3(p.x, this.feet + 0.75, p.z), new THREE.Vector3(0, -1, 0)), { max: 6, skip });
    if (ground) {
      const y = ground.point[1];
      this.feet += (y - this.feet) * Math.min(1, dt * (y > this.feet ? 12 : 9));
      this.onLevel(this.feet);
    }
    p.y = this.feet + this.eye;
  }

  isDoor: (id: string | null) => boolean = () => false;
}

interface Pose {
  position: THREE.Vector3;
  target: THREE.Vector3;
  distance: number;
  yaw: number;
  pitch: number;
  fov: number;
}

const MOVES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight']);
