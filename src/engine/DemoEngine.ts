/**
 * DemoEngine.ts — a real, playable canvas "virtual console" used when the
 * Play! WebAssembly core (public/engine/Play.wasm) is not installed.
 *
 * It is not a PS2 emulator; it is a fully self-contained interactive demo that
 * exercises the same engine contract (boot → frames → input → savestate), so
 * the whole web experience is usable and testable offline. The UI always
 * badges it clearly as DEMO.
 */

import type { PadButton } from '../core/ps2';
import type { EmulatorEngine, EngineEvents, EngineStatus } from './types';

const WIDTH = 640;
const HEIGHT = 448;

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return {
    next(): number {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    get state() { return a >>> 0; },
    set state(v: number) { a = v >>> 0; },
  };
}

/** Port tint colours (P1 cyan · P2 gold · P3 pink · P4 green). */
const PORT_COLORS = ['#57c8ff', '#ffd479', '#ff7d9c', '#8dffb0'] as const;
export const MAX_PORTS = 4;

interface DemoState {
  mode: 'attract' | 'boot' | 'game' | 'gameover';
  frame: number;
  bootPath: string | null;
  /** Per-port ship position (only active ports fly). */
  ships: { x: number }[];
  score: number;
  lives: number;
  level: number;
  enemies: { x: number; y: number; speed: number }[];
  bullets: { x: number; y: number }[];
  rngState: number;
  bootLinesShown: number;
  bootTick: number;
}

function initialState(bootPath: string | null): DemoState {
  const rng = mulberry32(0xdec0de);
  return {
    mode: 'attract',
    frame: 0,
    bootPath,
    ships: [
      { x: WIDTH / 2 },
      { x: WIDTH / 2 - 90 },
      { x: WIDTH / 2 + 90 },
      { x: WIDTH / 2 - 180 },
    ],
    score: 0,
    lives: 3,
    level: 1,
    enemies: [],
    bullets: [],
    rngState: rng.state,
    bootLinesShown: 0,
    bootTick: 0,
  };
}

const BOOT_SCRIPT = [
  'Play! Web — virtual EE BIOS v1.0 (HLE)',
  'Detecting Emotion Engine @ 294.912 MHz... OK',
  'DMAC: channels 0-9 online',
  'INTC: 24 lines armed',
  'SIF: IOP reset asserted, releasing...',
  'IOP: IOPRP300 loaded (HLE)',
  'SPU2: voice allocator ready @ 44100 Hz',
  'GSM: texture cache 1024 KiB',
  'EXP: host interface ready',
  'EELOAD: reading ELF headers...',
];

interface SavePayload {
  version: 1;
  state: DemoState;
}

export class DemoEngine implements EmulatorEngine {
  readonly kind = 'demo' as const;
  readonly displayName = 'Demo Core (software canvas)';

  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private raf = 0;
  private events: EngineEvents = {};
  private status: EngineStatus = 'idle';
  private pads: Set<PadButton>[] = [new Set(), new Set(), new Set(), new Set()];
  private activePorts: boolean[] = [true, false, false, false];
  private state: DemoState = initialState(null);
  private rng = mulberry32(0xdec0de);
  private lastTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private fps = 0;
  private disposed = false;

  constructor(events: EngineEvents = {}) {
    this.events = events;
  }

  // ------------------------------------------------------------------ plumbing

  private log(level: 'info' | 'warn' | 'error', text: string) {
    this.events.onLog?.({ time: Date.now(), level, text });
  }

  private setStatus(status: EngineStatus) {
    this.status = status;
    this.events.onStatus?.(status);
  }

  async init(canvas: HTMLCanvasElement): Promise<boolean> {
    this.canvas = canvas;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    this.ctx = canvas.getContext('2d');
    if (!this.ctx) return false;
    this.log('info', 'Demo core initialised (software canvas renderer).');
    this.log('info', 'Tip: drop Play! WebAssembly build into public/engine/ to run the real core.');
    this.setStatus('idle');
    this.lastTime = performance.now();
    this.tick();
    return true;
  }

  private loop() {
    this.raf = requestAnimationFrame(() => this.tick());
  }

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    const delta = Math.min(64, now - this.lastTime);
    this.lastTime = now;

    if (this.status === 'running') {
      this.update(delta);
      this.state.frame++;
    }
    this.render();

    this.fpsFrames++;
    this.fpsAccum += delta;
    if (this.fpsAccum >= 500) {
      this.fps = Math.round((this.fpsFrames * 1000) / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      this.events.onFrame?.({ fps: this.fps, frame: this.state.frame });
    }
    this.loop();
  }

  // ------------------------------------------------------------------ lifecycle

  private resetInternal(bootPath: string | null) {
    this.state = initialState(bootPath);
    this.rng = mulberry32(0xdec0de);
    this.pads = [new Set(), new Set(), new Set(), new Set()];
  }

  async bootElf(name: string, data: Uint8Array): Promise<void> {
    this.setStatus('loading');
    this.log('info', `ELF received: ${name} (${(data.length / 1024).toFixed(1)} KiB)`);
    if (data.length >= 4 && data[0] === 0x7f && data[1] === 0x45) {
      this.log('info', 'Magic OK: ELF executable recognised.');
    } else {
      this.log('warn', 'No ELF magic found — demo core will boot anyway.');
    }
    this.resetInternal(`elf:${name}`);
    this.state.mode = 'boot';
    this.setStatus('running');
  }

  async bootDisc(name: string, blob: Blob): Promise<void> {
    this.setStatus('loading');
    this.log('info', `Disc image mounted: ${name} (${(blob.size / (1024 * 1024)).toFixed(1)} MiB)`);
    this.resetInternal(`disc:${name}`);
    this.state.mode = 'boot';
    this.setStatus('running');
  }

  pause() {
    if (this.status === 'running') {
      this.setStatus('paused');
      this.log('info', 'Paused.');
    }
  }

  resume() {
    if (this.status === 'paused') {
      this.setStatus('running');
      this.log('info', 'Resumed.');
    }
  }

  async reset(): Promise<void> {
    this.resetInternal(null);
    this.setStatus('idle');
    this.log('info', 'Console reset to attract screen.');
  }

  screenshot(): string | null {
    return this.canvas ? this.canvas.toDataURL('image/png') : null;
  }

  setActivePorts(enabled: boolean[]): void {
    const next = Array.from({ length: MAX_PORTS }, (_, i) => !!enabled[i]);
    for (let i = 0; i < MAX_PORTS; i++) {
      if (this.activePorts[i] && !next[i]) this.pads[i].clear(); // avoid a stuck key from a removed player
    }
    this.activePorts = next;
  }

  private activePortIndices(): number[] {
    const out: number[] = [];
    for (let i = 0; i < MAX_PORTS; i++) if (this.activePorts[i]) out.push(i);
    return out;
  }

  setButton(port: number, button: PadButton, pressed: boolean): void {
    const p = Math.min(MAX_PORTS - 1, Math.max(0, Math.floor(port) || 0));
    if (pressed) this.pads[p].add(button); else this.pads[p].delete(button);
    const s = this.state;
    if (pressed && button === 'START' && s.mode === 'attract') {
      this.log('info', 'START pressed — booting virtual game.');
      s.mode = 'boot';
      s.bootLinesShown = 0;
      s.bootTick = 0;
      if (this.status === 'idle') this.setStatus('running');
    }
    if (pressed && button === 'CROSS' && s.mode === 'gameover') {
      s.mode = 'attract';
      s.score = 0;
      s.lives = 3;
      s.level = 1;
      s.enemies = [];
      s.bullets = [];
      this.log('info', 'Returning to attract screen.');
    }
  }

  stats() {
    return { fps: this.fps, frame: this.state.frame };
  }

  async saveState(): Promise<string> {
    const payload: SavePayload = { version: 1, state: JSON.parse(JSON.stringify({ ...this.state, rngState: this.rng.state })) };
    this.log('info', `State captured @ frame ${payload.state.frame}.`);
    return JSON.stringify(payload);
  }

  async loadState(serialized: string): Promise<void> {
    const payload = JSON.parse(serialized) as SavePayload;
    if (payload?.version !== 1 || !payload.state) throw new Error('Unrecognised save state format.');
    // Migrate pre-co-op saves (single shipX) to the per-port ships array.
    const legacy = payload.state as DemoState & { shipX?: number };
    if (typeof legacy.shipX === 'number') {
      const legacyX = legacy.shipX;
      legacy.ships = [0, 1, 2, 3].map((i) => ({
        x: Math.min(WIDTH - 28, Math.max(28, legacyX + (i - 1.5) * 70)),
      }));
      delete legacy.shipX;
    }
    this.state = legacy;
    if (!Array.isArray(this.state.ships) || this.state.ships.length !== MAX_PORTS) {
      this.state.ships = initialState(null).ships;
    }
    this.rng = mulberry32(payload.state.rngState || 0xdec0de);
    if (this.status === 'idle') this.setStatus('running');
    this.log('info', `State restored @ frame ${this.state.frame}.`);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.setStatus('stopped');
  }

  // ------------------------------------------------------------------ simulation

  private update(deltaMs: number) {
    const s = this.state;
    const dt = deltaMs / 1000;

    if (s.mode === 'boot') {
      s.bootTick += deltaMs;
      const target = Math.min(BOOT_SCRIPT.length + 1, Math.floor(s.bootTick / 260));
      if (target > s.bootLinesShown) {
        const idx = s.bootLinesShown;
        if (idx < BOOT_SCRIPT.length) {
          this.log('info', BOOT_SCRIPT[idx]);
        } else if (s.bootPath) {
          this.log('info', `BOOT2 = ${s.bootPath}`);
        }
        s.bootLinesShown = target;
      }
      if (s.bootLinesShown > BOOT_SCRIPT.length) {
        s.mode = 'game';
        this.log('info', 'Executable started.');
      }
      return;
    }

    if (s.mode !== 'game' && s.mode !== 'gameover') return;

    // Ship movement + fire, per active port.
    const speed = 330 * dt;
    const ports = this.activePortIndices();
    if (ports.length === 0) ports.push(0); // engine stays playable if UI reports nobody
    for (const p of ports) {
      const pad = this.pads[p];
      const ship = s.ships[p];
      if (pad.has('LEFT')) ship.x = Math.max(28, ship.x - speed);
      if (pad.has('RIGHT')) ship.x = Math.min(WIDTH - 28, ship.x + speed);
    }

    // Bullets.
    for (const b of s.bullets) b.y -= 430 * dt;
    s.bullets = s.bullets.filter((b) => b.y > -8);
    const bulletCap = 6 + 2 * (ports.length - 1);
    for (const p of ports) {
      if (this.pads[p].has('CROSS') && s.frame % 9 === 0 && s.bullets.length < bulletCap) {
        s.bullets.push({ x: s.ships[p].x, y: HEIGHT - 64 });
      }
    }

    // Spawn enemies.
    if (s.mode === 'game' && s.frame % Math.max(18, 46 - s.level * 3) === 0 && s.enemies.length < 8) {
      s.enemies.push({ x: 40 + this.rng.next() * (WIDTH - 80), y: -24, speed: 60 + s.level * 22 + this.rng.next() * 40 });
    }

    for (const e of s.enemies) e.y += e.speed * dt;

    // Bullet ↔ enemy.
    for (const e of s.enemies) {
      for (const b of s.bullets) {
        if (Math.abs(e.x - b.x) < 18 && Math.abs(e.y - b.y) < 16) {
          e.y = HEIGHT + 100; // mark for removal
          b.y = -100;
          s.score += 10 * s.level;
        }
      }
    }
    s.bullets = s.bullets.filter((b) => b.y > -50);

    // Enemy ↔ ship / leaks (checked against every active ship).
    for (const e of s.enemies) {
      let hitsShip = false;
      if (e.y > HEIGHT * 0.55) { // only near-miss zone matters
        for (const p of ports) {
          if (Math.abs(e.x - s.ships[p].x) < 24 && Math.abs(e.y - (HEIGHT - 40)) < 22) {
            hitsShip = true;
            break;
          }
        }
      }
      if (hitsShip || e.y > HEIGHT + 30) {
        e.y = HEIGHT + 100;
        if (hitsShip) {
          s.lives -= 1;
          this.log('warn', `Hull hit! Lives remaining: ${Math.max(0, s.lives)}`);
          if (s.lives <= 0) {
            s.mode = 'gameover';
            this.log('error', `Game over — final score ${s.score}.`);
          }
        }
      }
    }
    s.enemies = s.enemies.filter((e) => e.y < HEIGHT + 50);

    // Level progression.
    if (s.score >= s.level * 120) {
      s.level += 1;
      this.log('info', `Level ${s.level} — enemy velocity increased.`);
    }
  }

  // ------------------------------------------------------------------ rendering

  private render() {
    const ctx = this.ctx;
    if (!ctx) return;
    const s = this.state;

    // Backdrop.
    const bg = ctx.createLinearGradient(0, 0, 0, HEIGHT);
    bg.addColorStop(0, '#030b1e');
    bg.addColorStop(0.6, '#071534');
    bg.addColorStop(1, '#0b1d42');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // Starfield (two parallax layers).
    for (let layer = 0; layer < 2; layer++) {
      const count = layer === 0 ? 70 : 45;
      const speed = layer === 0 ? 0.32 : 0.12;
      for (let i = 0; i < count; i++) {
        const px = ((i * 733 + layer * 389) % WIDTH + WIDTH) % WIDTH;
        const base = (i * 149 + layer * 61) % HEIGHT;
        const py = (base + s.frame * speed) % HEIGHT;
        const size = layer === 0 ? 1.6 : 1;
        ctx.globalAlpha = layer === 0 ? 0.9 : 0.55;
        ctx.fillStyle = '#cfe8ff';
        ctx.fillRect(px, py, size, size);
      }
    }
    ctx.globalAlpha = 1;

    if (s.mode === 'attract') {
      this.renderLogo(ctx, s);
    } else if (s.mode === 'boot') {
      this.renderBoot(ctx, s);
    } else {
      this.renderGame(ctx, s);
    }

    // Scanlines + vignette for a retro display feel.
    ctx.fillStyle = 'rgba(0,0,0,0.10)';
    for (let y = 0; y < HEIGHT; y += 4) ctx.fillRect(0, y, WIDTH, 1.4);
    const vignette = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.45, WIDTH / 2, HEIGHT / 2, WIDTH * 0.75);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  private renderLogo(ctx: CanvasRenderingContext2D, s: DemoState) {
    const pulse = 0.72 + Math.sin(s.frame / 28) * 0.28;

    ctx.textAlign = 'center';
    ctx.fillStyle = `rgba(127,215,255,${0.35 + pulse * 0.35})`;
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.fillText('E M U L A T O R   W E B   B A S E', WIDTH / 2, 150);

    ctx.fillStyle = '#eaf6ff';
    ctx.font = '800 64px system-ui, sans-serif';
    ctx.shadowColor = '#2f9dff';
    ctx.shadowBlur = 34 * pulse;
    ctx.fillText('PLAY!', WIDTH / 2, 232);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#9db8d8';
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.fillText('P L A Y S T A T I O N  2  ·  W E B', WIDTH / 2, 258);

    const players = this.activePortIndices().length || 1;
    if (players > 1) {
      ctx.fillStyle = '#8dffb0';
      ctx.font = '700 12px ui-monospace, monospace';
      ctx.fillText(`C O - O P   ${players}   P L A Y E R S`, WIDTH / 2, 336);
    }
    if (Math.floor(s.frame / 40) % 2 === 0) {
      ctx.fillStyle = '#7fd7ff';
      ctx.font = '700 15px ui-monospace, monospace';
      ctx.fillText('PRESS START', WIDTH / 2, 360);
    }
    ctx.fillStyle = 'rgba(150,180,210,0.65)';
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText('demo core — drop Play.wasm into public/engine for the real thing', WIDTH / 2, 420);
    ctx.textAlign = 'left';
  }

  private renderBoot(ctx: CanvasRenderingContext2D, s: DemoState) {
    ctx.fillStyle = '#04070f';
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.font = '13px ui-monospace, monospace';
    let y = 44;
    ctx.fillStyle = '#8dffb0';
    for (let i = 0; i < Math.min(s.bootLinesShown, BOOT_SCRIPT.length); i++) {
      ctx.fillText(BOOT_SCRIPT[i], 34, y);
      y += 22;
    }
    if (s.bootLinesShown > BOOT_SCRIPT.length && s.bootPath) {
      ctx.fillText(`BOOT2 = ${s.bootPath}`, 34, y);
      y += 22;
    }
    if (Math.floor(s.frame / 14) % 2 === 0) {
      ctx.fillRect(34, y, 9, 15);
    }
  }

  private renderGame(ctx: CanvasRenderingContext2D, s: DemoState) {
    // HUD.
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.fillStyle = '#7fd7ff';
    ctx.fillText(`SCORE ${String(s.score).padStart(6, '0')}`, 18, 26);
    ctx.fillStyle = '#ffd479';
    ctx.textAlign = 'right';
    ctx.fillText(`LEVEL ${s.level}`, WIDTH - 18, 26);
    if (this.activePortIndices().length > 1) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#8dffb0';
      ctx.fillText(`CO-OP ${this.activePortIndices().length}P`, WIDTH / 2, 26);
    }
    ctx.textAlign = 'left';
    for (let i = 0; i < s.lives; i++) {
      ctx.fillStyle = '#ff7d9c';
      ctx.beginPath();
      ctx.moveTo(26 + i * 22, 40);
      ctx.lineTo(20 + i * 22, 54);
      ctx.lineTo(32 + i * 22, 54);
      ctx.closePath();
      ctx.fill();
    }

    // Enemies (magenta diamonds).
    for (const e of s.enemies) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#e06bff';
      ctx.shadowColor = '#b64bff';
      ctx.shadowBlur = 12;
      ctx.fillRect(-9, -9, 18, 18);
      ctx.restore();
    }
    ctx.shadowBlur = 0;

    // Bullets.
    ctx.fillStyle = '#8dffb0';
    for (const b of s.bullets) ctx.fillRect(b.x - 2, b.y - 8, 4, 12);

    // Ships — one per active port, tinted by port colour.
    const ports = this.activePortIndices();
    const shown = ports.length > 0 ? ports : [0];
    for (const p of shown) {
      const color = PORT_COLORS[p];
      ctx.save();
      ctx.translate(s.ships[p].x, HEIGHT - 44);
      ctx.fillStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.moveTo(0, -22);
      ctx.lineTo(-17, 14);
      ctx.lineTo(-7, 8);
      ctx.lineTo(0, 13);
      ctx.lineTo(7, 8);
      ctx.lineTo(17, 14);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.shadowBlur = 0;

      // Port label under the ship.
      ctx.fillStyle = color;
      ctx.font = '700 10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`P${p + 1}`, s.ships[p].x, HEIGHT - 6);
      ctx.textAlign = 'left';

      // Exhaust flame.
      ctx.fillStyle = `rgba(255,${160 + Math.floor(Math.sin(s.frame / 2 + p) * 60)},60,0.9)`;
      ctx.beginPath();
      ctx.moveTo(s.ships[p].x - 5, HEIGHT - 28);
      ctx.lineTo(s.ships[p].x + 5, HEIGHT - 28);
      ctx.lineTo(s.ships[p].x, HEIGHT - 12 - (s.frame % 3) * 4);
      ctx.closePath();
      ctx.fill();
    }

    if (s.mode === 'gameover') {
      ctx.fillStyle = 'rgba(3,7,18,0.72)';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ff7d9c';
      ctx.font = '800 44px system-ui, sans-serif';
      ctx.fillText('GAME OVER', WIDTH / 2, HEIGHT / 2 - 18);
      ctx.fillStyle = '#eaf6ff';
      ctx.font = '600 16px ui-monospace, monospace';
      ctx.fillText(`FINAL SCORE  ${s.score}`, WIDTH / 2, HEIGHT / 2 + 18);
      ctx.fillStyle = '#9db8d8';
      ctx.font = '13px ui-monospace, monospace';
      ctx.fillText('press CROSS to return', WIDTH / 2, HEIGHT / 2 + 56);
      ctx.textAlign = 'left';
    }
  }
}
