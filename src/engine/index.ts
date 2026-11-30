/**
 * engine/index.ts — engine factory. Chooses the real Play! WebAssembly core
 * when public/engine/Play.js is present, otherwise the built-in demo core.
 */

import { DemoEngine } from './DemoEngine';
import { WasmPlayEngine } from './WasmPlayEngine';
import type { EmulatorEngine, EngineEvents } from './types';

export type EnginePreference = 'auto' | 'wasm' | 'demo';

export async function createEngine(preference: EnginePreference, events: EngineEvents = {}): Promise<EmulatorEngine> {
  if (preference === 'demo') return new DemoEngine(events);
  const available = await WasmPlayEngine.probe();
  if (available) return new WasmPlayEngine(events);
  if (preference === 'wasm') {
    // Caller asked specifically for wasm; still return an unusable-but-safe demo
    // rather than crash — the UI logs the reason.
    const engine = new DemoEngine(events);
    events.onLog?.({ time: Date.now(), level: 'warn', text: 'public/engine/Play.wasm not found — fell back to Demo core.' });
    return engine;
  }
  return new DemoEngine(events);
}

export { DemoEngine, WasmPlayEngine };
