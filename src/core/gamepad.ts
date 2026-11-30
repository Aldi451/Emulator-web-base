/**
 * gamepad.ts — Gamepad API adapter for standard-layout controllers
 * (XInput / DualShock 4 / DualSense / most Bluetooth gamepads that pair with
 * the OS and show up in `navigator.getGamepads()`).
 *
 * Wired or wireless makes no difference to the API: once the OS pairs the
 * pad, polling `navigator.getGamepads()` sees it. The Player polls every
 * animation frame and feeds the diff into the same `pressButton()` path the
 * keyboard and touch controls use, so both engines (demo + wasm) work.
 *
 * Not supported (by design): non-standard mappings (e.g. raw HID devices with
 * `mapping: ''`), right-stick analog emulation, and rumble — the engine
 * interface has no analog/rumble path yet.
 */

import { PAD_BUTTONS, type PadButton } from './ps2';

/** Human-readable label per standard-layout button index, for the settings UI. */
export const STANDARD_BUTTON_LABELS: readonly string[] = [
  'A / ✕', 'B / ◯', 'X / ◻', 'Y / △',
  'LB (L1)', 'RB (R1)', 'LT (L2, analog)', 'RT (R2, analog)',
  'Back (Select)', 'Start', 'L3', 'R3',
  'D-Pad Up', 'D-Pad Down', 'D-Pad Left', 'D-Pad Right',
  'Guide / Home', 'Touchpad click',
] as const;

/** Standard Gamepad button index → PS2 button. Entries for Home/Guide/touchpad are undefined. */
export const GAMEPAD_BUTTON_MAP: readonly (PadButton | undefined)[] = [
  'CROSS',    // 0  A / ✕
  'CIRCLE',   // 1  B / ◯
  'SQUARE',   // 2  X / ◻
  'TRIANGLE', // 3  Y / △
  'L1',       // 4  LB / L1
  'R1',       // 5  RB / R1
  'L2',       // 6  LT / L2 — analog trigger, thresholded
  'R2',       // 7  RT / R2 — analog trigger, thresholded
  'SELECT',   // 8  Back / Share
  'START',    // 9  Start / Options
  'L3',       // 10 L3
  'R3',       // 11 R3
  'UP',       // 12 D-pad up
  'DOWN',     // 13 D-pad down
  'LEFT',     // 14 D-pad left
  'RIGHT',    // 15 D-pad right
  // 16 = Guide/Home — no PS2 equivalent, ignored
  // 17 = Touchpad click (DualShock/DualSense) — ignored
] as const;

/** Digital threshold for triggers and stick direction. */
export const GAMEPAD_THRESHOLD = 0.5;
/** Left stick deflection needed to register as a D-pad direction. */
export const STICK_DEADZONE = 0.45;

export interface GamepadButtonLike {
  pressed: boolean;
  value: number;
}

/** Structural subset of the DOM `Gamepad` interface — keeps the helpers testable in node. */
export interface GamepadLike {
  readonly connected: boolean;
  readonly id: string;
  readonly mapping?: string;
  readonly buttons: readonly GamepadButtonLike[];
  readonly axes: readonly number[];
}

/** Default index a PS2 button is bound to without user overrides. */
export function defaultIndexFor(button: PadButton): number | undefined {
  const idx = GAMEPAD_BUTTON_MAP.indexOf(button);
  return idx >= 0 ? idx : undefined;
}

/**
 * Build the effective index → PadButton map for a gamepad, applying the user's
 * per-button overrides on top of the standard layout. An override wins over
 * whatever currently occupies the target index (last write wins).
 */
export function buildEffectiveIndexMap(overrides: Record<string, number>): (PadButton | undefined)[] {
  const map = GAMEPAD_BUTTON_MAP.slice();
  const known = new Set<string>(PAD_BUTTONS);
  for (const [button, index] of Object.entries(overrides)) {
    if (!known.has(button)) continue;
    if (!Number.isInteger(index) || index < 0 || index >= 64) continue;
    for (let i = 0; i < map.length; i++) if (map[i] === button) map[i] = undefined;
    while (map.length <= index) map.push(undefined);
    map[index] = button as PadButton;
  }
  return map;
}

function buttonValue(btn: GamepadButtonLike | undefined): number {
  if (!btn) return 0;
  return typeof btn.value === 'number' ? btn.value : btn.pressed ? 1 : 0;
}

export interface ComputeOptions {
  /** PS2 button → gamepad button index overrides (see buildEffectiveIndexMap). */
  map?: Record<string, number>;
  /** Left-stick deadzone, clamped to 0.05–0.95. */
  deadzone?: number;
  /** Left stick registers as a digital D-pad (default true). */
  stickAsDpad?: boolean;
}

/**
 * Compute the PS2 buttons currently held on a standard-layout pad.
 * The left stick acts as a digital D-pad unless disabled; the right stick is unused.
 */
export function computePressedButtons(gp: GamepadLike, options: ComputeOptions = {}): Set<PadButton> {
  const deadzone = Math.min(0.95, Math.max(0.05, options.deadzone ?? STICK_DEADZONE));
  const stickAsDpad = options.stickAsDpad ?? true;
  const indexMap = options.map && Object.keys(options.map).length > 0
    ? buildEffectiveIndexMap(options.map)
    : GAMEPAD_BUTTON_MAP;
  const out = new Set<PadButton>();
  for (let i = 0; i < indexMap.length; i++) {
    const target = indexMap[i];
    if (!target) continue;
    const value = buttonValue(gp.buttons[i]);
    if (value >= GAMEPAD_THRESHOLD) out.add(target);
  }
  if (stickAsDpad) {
    const x = gp.axes[0] ?? 0;
    const y = gp.axes[1] ?? 0;
    if (x <= -deadzone) out.add('LEFT');
    else if (x >= deadzone) out.add('RIGHT');
    if (y <= -deadzone) out.add('UP');
    else if (y >= deadzone) out.add('DOWN');
  }
  return out;
}

/** First connected pad in the polling list, or null. */
export function firstActiveGamepad<T extends GamepadLike>(pads: ArrayLike<T | null>): T | null {
  for (let i = 0; i < pads.length; i++) {
    const gp = pads[i];
    if (gp && gp.connected) return gp;
  }
  return null;
}

/** Trim vendor/product hex prefixes from a pad id for display ("054c-0ce6-Wireless Controller" → "Wireless Controller"). */
export function describeGamepad(id: string): string {
  const cleaned = id
    .replace(/^\s*(?:[0-9a-f]{2,8}[-: ]+){1,4}\s*/i, '')
    .replace(/^[\s()\-–—]+|[\s()\-–—]+$/g, '')
    .trim();
  return /[a-z0-9]/i.test(cleaned) ? cleaned.slice(0, 48) : 'Gamepad';
}

export interface ButtonTransition {
  button: PadButton;
  pressed: boolean;
}

/** Diff two held-button sets; one transition per button that changed state. */
export function diffButtonSets(prev: ReadonlySet<PadButton>, next: ReadonlySet<PadButton>): ButtonTransition[] {
  const out: ButtonTransition[] = [];
  for (const button of next) if (!prev.has(button)) out.push({ button, pressed: true });
  for (const button of prev) if (!next.has(button)) out.push({ button, pressed: false });
  return out;
}

/**
 * Pick the preferred pad from the polling list.
 * - deviceId 'auto' (or unknown) → first connected pad
 * - a specific Gamepad.id → that pad if connected; otherwise fall back to the first connected pad
 */
export function pickPreferredPad<T extends GamepadLike>(pads: ArrayLike<T | null>, deviceId: string): T | null {
  if (deviceId && deviceId !== 'auto') {
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected && gp.id === deviceId) return gp;
    }
  }
  return firstActiveGamepad(pads);
}

export interface PadPortAssignment {
  enabled: boolean;
  /** 'off' | 'auto' | exact Gamepad.id */
  gamepad: string;
}

/**
 * Resolve which pad (if any) drives each port.
 *
 * Rules, in port order (P1 → P4):
 *  - disabled ports and ports with gamepad 'off' get null;
 *  - a port bound to a specific Gamepad.id takes that pad — a pad already
 *    claimed by a lower port cannot be claimed twice (first port wins);
 *  - a port on 'auto' takes the first connected pad not already claimed.
 */
export function assignPadsToPorts<T extends GamepadLike>(
  pads: ArrayLike<T | null>,
  ports: readonly PadPortAssignment[],
): (T | null)[] {
  const used = new Set<number>();
  const resolved: (T | null)[] = new Array(ports.length).fill(null);
  const findPad = (id: string): number => {
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected && gp.id === id) return i;
    }
    return -1;
  };
  // Pass 1: explicit id bindings (lower port wins a contested pad).
  ports.forEach((port, portIndex) => {
    if (!port.enabled || port.gamepad === 'off' || port.gamepad === 'auto') return;
    const idx = findPad(port.gamepad);
    if (idx >= 0 && !used.has(idx)) {
      used.add(idx);
      resolved[portIndex] = pads[idx];
    }
  });
  // Pass 2: 'auto' ports take the first unclaimed connected pad.
  ports.forEach((port, portIndex) => {
    if (!port.enabled || port.gamepad === 'off') return;
    if (resolved[portIndex]) return;
    if (port.gamepad !== 'auto') return; // explicit binding, already handled
    for (let i = 0; i < pads.length; i++) {
      const gp = pads[i];
      if (gp && gp.connected && !used.has(i)) {
        used.add(i);
        resolved[portIndex] = gp;
        break;
      }
    }
  });
  return resolved;
}
