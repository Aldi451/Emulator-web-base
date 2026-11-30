/**
 * types.ts — engine abstraction shared by the demo core and the real
 * Play! WebAssembly core. The UI only ever talks to this interface.
 */

import type { PadButton } from '../core/ps2';

export type EngineKind = 'demo' | 'wasm';
export type EngineStatus = 'idle' | 'loading' | 'running' | 'paused' | 'stopped' | 'error';

export interface EngineStats {
  fps: number;
  frame: number;
}

export interface EngineLogEntry {
  time: number;
  level: 'info' | 'warn' | 'error';
  text: string;
}

export interface EngineEvents {
  onStatus?: (status: EngineStatus) => void;
  onLog?: (entry: EngineLogEntry) => void;
  onFrame?: (stats: EngineStats) => void;
}

export interface EmulatorEngine {
  readonly kind: EngineKind;
  readonly displayName: string;
  /** Try to initialise against a canvas. Returns false when unavailable. */
  init(canvas: HTMLCanvasElement): Promise<boolean>;
  /** Boot a PlayStation 2 ELF executable (raw bytes). */
  bootElf(name: string, data: Uint8Array): Promise<void>;
  /** Boot a disc image. The engine may stream from the Blob. */
  bootDisc(name: string, blob: Blob): Promise<void>;
  pause(): void;
  resume(): void;
  /** Stop emulation and release per-game state (keeps the engine reusable). */
  reset(): Promise<void>;
  /** PNG data URL of the current frame, or null if nothing is rendered yet. */
  screenshot(): string | null;
  setButton(button: PadButton, pressed: boolean): void;
  stats(): EngineStats;
  /** Serialize the running state (JSON string). Throws when unsupported. */
  saveState(): Promise<string>;
  /** Restore a state produced by saveState(). Throws when unsupported. */
  loadState(state: string): Promise<void>;
  dispose(): void;
}

export function formatEngineLog(entry: EngineLogEntry): string {
  const stamp = new Date(entry.time).toISOString().slice(11, 23);
  return `[${stamp}] [${entry.level.toUpperCase().padEnd(5)}] ${entry.text}`;
}
