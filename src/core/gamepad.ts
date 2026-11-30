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

import type { PadButton } from './ps2';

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

export const TRIGGER_INDICES = new Set([6, 7]);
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

function buttonValue(btn: GamepadButtonLike | undefined): number {
  if (!btn) return 0;
  return typeof btn.value === 'number' ? btn.value : btn.pressed ? 1 : 0;
}

/**
 * Compute the PS2 buttons currently held on a standard-layout pad.
 * The left stick acts as a digital D-pad; the right stick is unused.
 */
export function computePressedButtons(gp: GamepadLike, stickDeadzone = STICK_DEADZONE): Set<PadButton> {
  const out = new Set<PadButton>();
  for (let i = 0; i < GAMEPAD_BUTTON_MAP.length; i++) {
    const target = GAMEPAD_BUTTON_MAP[i];
    if (!target) continue;
    const value = buttonValue(gp.buttons[i]);
    if (TRIGGER_INDICES.has(i)) {
      if (value >= GAMEPAD_THRESHOLD) out.add(target);
    } else if (value >= GAMEPAD_THRESHOLD) {
      out.add(target);
    }
  }
  const x = gp.axes[0] ?? 0;
  const y = gp.axes[1] ?? 0;
  if (x <= -stickDeadzone) out.add('LEFT');
  else if (x >= stickDeadzone) out.add('RIGHT');
  if (y <= -stickDeadzone) out.add('UP');
  else if (y >= stickDeadzone) out.add('DOWN');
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
