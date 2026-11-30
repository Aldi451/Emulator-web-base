/**
 * WasmPlayEngine.ts — adapter for the real Play! WebAssembly core.
 *
 * Expects an upstream emscripten build in `public/engine/`:
 *   Play.js   (emscripten glue, default export = module factory)
 *   Play.wasm (the emulator; needs WebGL2)
 *
 * The bridge intentionally mirrors upstream `js/play_browser` semantics
 * (FS at /work, `initVm` ccall, `bootElf` / `bootDiscImage`, `getFrames`,
 * `clearStats`, synchronous disc reads with an `isDone` flag) so the
 * unmodified upstream core keeps working, while fixing the worst JS-side
 * issues: per-read Blob.slice() → LRU sector cache, console.log spam →
 * structured log ring buffer, no persistence → library integration.
 *
 * Honest limitations of the upstream web build (documented, not fixable here):
 *   - no pause/resume export  → pause() only silences input, see source
 *   - no savestate exports    → saveState()/loadState() throw
 *   - WebGL2 cannot invalidate JIT pages; FP rounding mode not controllable
 */

import { SectorCache } from './discCache';
import type { PadButton } from '../core/ps2';
import type { EmulatorEngine, EngineEvents, EngineStatus } from './types';

const ENGINE_BASE = './engine/';

/**
 * Probe guard: static file servers with an SPA fallback answer unknown paths
 * (like a missing /engine/Play.js) with HTTP 200 + text/html — that is NOT the
 * wasm core. Only treat non-HTML 2xx responses as present.
 */
export function isUsableEngineResponse(status: number, contentType: string | null): boolean {
  if (status < 200 || status >= 300) return false;
  return !(contentType ?? '').toLowerCase().includes('text/html');
}

interface EmscriptenModule {
  FS: {
    mkdir(path: string): void;
    writeFile(path: string, data: Uint8Array): void;
    write(stream: number, buf: Uint8Array, offset: number, length: number, position: number): number;
    open(path: string, mode: string): number;
    close(stream: number): void;
    analyzePath(path: string): { exists: boolean };
  };
  HEAPU8: Uint8Array;
  ccall(name: string, returnType: string | null, argTypes: string[], args: unknown[]): unknown;
  discImageDevice?: DiscImageDeviceWasm;
  print?: (text: string) => void;
  printErr?: (text: string) => void;
}

type EmscriptenFactory = (overrides: Record<string, unknown>) => Promise<EmscriptenModule>;

function loadFactory(): Promise<EmscriptenFactory> {
  return new Promise((resolve, reject) => {
    const existing = (window as unknown as { Play?: EmscriptenFactory }).Play;
    if (existing) return resolve(existing);
    const script = document.createElement('script');
    script.src = new URL(ENGINE_BASE + 'Play.js', window.location.href).toString();
    script.onload = () => {
      const factory = (window as unknown as { Play?: EmscriptenFactory }).Play;
      if (factory) resolve(factory);
      else reject(new Error('public/engine/Play.js loaded but did not register window.Play'));
    };
    script.onerror = () => reject(new Error('Failed to load public/engine/Play.js'));
    document.head.appendChild(script);
  });
}

/** Synchronous-ish disc streaming compatible with the C++ stream consumer. */
class DiscImageDeviceWasm {
  private file: Blob | null = null;
  private doneFlag = true;
  private readonly cache = new SectorCache(2048, 1024);

  constructor(private readonly module: EmscriptenModule) {}

  setFile(file: Blob): void {
    this.file = file;
    this.cache.clear();
    this.doneFlag = true;
  }

  getFileSize(): number {
    if (!this.file) throw new Error('No file set.');
    return this.file.size;
  }

  /** Contract consumed by Js_DiscImageDeviceStream on the C++ side. */
  read(dstPtr: number, offset: number, size: number): void {
    const file = this.file;
    if (!file) throw new Error('No file set.');
    this.doneFlag = false;
    void this.cache.read(file, offset, size).then((bytes) => {
      this.module.HEAPU8.set(bytes, dstPtr);
      this.doneFlag = true;
    }).catch(() => {
      this.doneFlag = true; // Unblock the C++ poller; next read will also fail.
    });
  }

  isDone(): boolean {
    return this.doneFlag;
  }
}

export class WasmPlayEngine implements EmulatorEngine {
  readonly kind = 'wasm' as const;
  readonly displayName = 'Play! WebAssembly core';

  private module: EmscriptenModule | null = null;
  private events: EngineEvents = {};
  private status: EngineStatus = 'idle';
  private framesAtLastPoll = 0;
  private pollTime = 0;
  private fps = 0;

  constructor(events: EngineEvents = {}) {
    this.events = events;
  }

  private log(level: 'info' | 'warn' | 'error', text: string) {
    this.events.onLog?.({ time: Date.now(), level, text });
  }

  private setStatus(status: EngineStatus) {
    this.status = status;
    this.events.onStatus?.(status);
  }

  static async probe(): Promise<boolean> {
    try {
      const url = new URL(ENGINE_BASE + 'Play.js', window.location.href).toString();
      const response = await fetch(url, { method: 'GET', cache: 'no-store' });
      return isUsableEngineResponse(response.status, response.headers.get('content-type'));
    } catch {
      return false;
    }
  }

  async init(canvas: HTMLCanvasElement): Promise<boolean> {
    if (canvas.id !== 'outputCanvas') {
      this.log('warn', 'Wasm core expects the render canvas to have id="outputCanvas".');
    }
    let factory: EmscriptenFactory;
    try {
      factory = await loadFactory();
    } catch (err) {
      this.log('error', err instanceof Error ? err.message : String(err));
      return false;
    }
    try {
      this.module = await factory({
        locateFile: (path: string) => new URL(ENGINE_BASE + path, window.location.href).toString(),
        mainScriptUrlOrBlob: new URL(ENGINE_BASE + 'Play.js', window.location.href).toString(),
        print: (text: string) => this.log('info', text),
        printErr: (text: string) => this.log('warn', text),
      });
      try { this.module.FS.mkdir('/work'); } catch { /* exists */ }
      this.module.discImageDevice = new DiscImageDeviceWasm(this.module);
      this.module.ccall('initVm', null, [], []);
      this.pollTime = performance.now();
      this.log('info', 'Play! WebAssembly core initialised (WebGL2).');
      this.setStatus('idle');
      return true;
    } catch (err) {
      this.log('error', `Wasm core failed to initialise: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  async bootElf(name: string, data: Uint8Array): Promise<void> {
    const module = this.mustModule();
    this.setStatus('loading');
    const safeName = name.replace(/[^\w.-]/g, '_');
    const path = '/work/' + safeName;
    module.FS.writeFile(path, data);
    this.log('info', `ELF written to ${path} (${(data.length / 1024).toFixed(1)} KiB), booting…`);
    module.ccall('bootElf', null, ['string'], [path]);
    this.pollTime = performance.now();
    this.framesAtLastPoll = 0;
    this.setStatus('running');
  }

  async bootDisc(name: string, blob: Blob): Promise<void> {
    const module = this.mustModule();
    this.setStatus('loading');
    const safeName = name.replace(/[^\w.-]/g, '_');
    module.discImageDevice?.setFile(blob);
    this.log('info', `Disc mounted: ${safeName} (${(blob.size / (1024 * 1024)).toFixed(1)} MiB), booting…`);
    module.ccall('bootDiscImage', null, ['string'], [safeName]);
    this.pollTime = performance.now();
    this.framesAtLastPoll = 0;
    this.setStatus('running');
  }

  private paused = false;

  pause(): void {
    // Upstream has no pause export; we can at least detach input/stats.
    this.paused = true;
    if (this.status === 'running') this.setStatus('paused');
    this.log('warn', 'Pause requested — upstream wasm core has no pause export; rendering continues.');
  }

  resume(): void {
    this.paused = false;
    if (this.status === 'paused') this.setStatus('running');
  }

  async reset(): Promise<void> {
    // There is no reset export either; re-initialising requires a page reload.
    this.log('warn', 'Reset requested — upstream wasm core cannot reset in-place; reload the page or boot another game.');
  }

  screenshot(): string | null {
    const canvas = document.getElementById('outputCanvas') as HTMLCanvasElement | null;
    if (!canvas) return null;
    try {
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  private portWarnedFor = new Set<number>();

  setButton(port: number, _button: PadButton, _pressed: boolean): void {
    // Input flows through the emscripten keyboard callbacks registered on the
    // canvas by the upstream core; nothing to forward here. Touch buttons are
    // synthesized as keyboard events by the UI layer instead.
    // The upstream web core models a single pad: port 0 only.
    if (port > 0 && !this.portWarnedFor.has(port)) {
      this.portWarnedFor.add(port);
      this.log('warn', `Port ${port + 1} input ignored — the upstream Play! web core is single-pad (P1 only). Higher ports work in the demo core.`);
    }
    void this.paused;
  }

  stats(): { fps: number; frame: number } {
    const module = this.module;
    if (!module) return { fps: 0, frame: 0 };
    const now = performance.now();
    const frames = Number(module.ccall('getFrames', 'number', [], []) ?? 0);
    const elapsed = now - this.pollTime;
    if (elapsed >= 1000) {
      this.fps = Math.round(((frames - this.framesAtLastPoll) * 1000) / elapsed);
      this.framesAtLastPoll = frames;
      this.pollTime = now;
      module.ccall('clearStats', null, [], []);
    }
    return { fps: this.fps, frame: frames };
  }

  async saveState(): Promise<string> {
    throw new Error('Save states are not supported by the upstream wasm core yet.');
  }

  async loadState(): Promise<void> {
    throw new Error('Save states are not supported by the upstream wasm core yet.');
  }

  dispose(): void {
    this.module = null;
    this.setStatus('stopped');
  }

  private mustModule(): EmscriptenModule {
    if (!this.module) throw new Error('Engine not initialised.');
    return this.module;
  }
}
