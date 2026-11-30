/**
 * ps2.ts — shared PlayStation 2 constants and controller definitions.
 * Values cross-checked against the upstream Play! source (Ps2Const.h,
 * input/ControllerInfo.cpp) — see docs/STUDY.md §7.
 */

export const PS2 = {
  EE_RAM_SIZE: 0x04000000,
  EE_BASE_RAM_SIZE: 0x02000000,
  EE_BIOS_ADDR: 0x1fc00000,
  EE_BIOS_SIZE: 0x00400000,
  EE_SPR_ADDR: 0x04000000,
  EE_SPR_SIZE: 0x00004000,
  EE_CLOCK_FREQ: 0x11940000,
  IOP_RAM_SIZE: 0x00400000,
  IOP_SCRATCH_ADDR: 0x1f800000,
  IOP_SCRATCH_SIZE: 0x00001000,
  IOP_CLOCK_BASE_FREQ: 44100 * 256 * 3,
  VUMEM0ADDR: 0x11004000,
  VUMEM0SIZE: 0x00001000,
  MICROMEM0ADDR: 0x11000000,
  MICROMEM0SIZE: 0x00001000,
  VUMEM1ADDR: 0x1100c000,
  VUMEM1SIZE: 0x00004000,
  MICROMEM1ADDR: 0x11008000,
  MICROMEM1SIZE: 0x00004000,
  SPU_RAM_SIZE: 0x00200000,
} as const;

export type PadButton =
  | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT'
  | 'CROSS' | 'CIRCLE' | 'SQUARE' | 'TRIANGLE'
  | 'START' | 'SELECT'
  | 'L1' | 'L2' | 'L3' | 'R1' | 'R2' | 'R3';

export const PAD_BUTTONS: PadButton[] = [
  'UP', 'DOWN', 'LEFT', 'RIGHT',
  'CROSS', 'CIRCLE', 'SQUARE', 'TRIANGLE',
  'START', 'SELECT',
  'L1', 'L2', 'L3', 'R1', 'R2', 'R3',
];

/** PS2-style button glyphs (unicode geometric shapes, not emoji). */
export const PAD_GLYPHS: Record<PadButton, string> = {
  UP: '▲', DOWN: '▼', LEFT: '◀', RIGHT: '▶',
  CROSS: '✕', CIRCLE: '◯', SQUARE: '◻', TRIANGLE: '△',
  START: 'START', SELECT: 'SELECT',
  L1: 'L1', L2: 'L2', L3: 'L3', R1: 'R1', R2: 'R2', R3: 'R3',
};

/** Default keyboard map — mirrors the upstream ui_js binding defaults. */
export const DEFAULT_KEY_MAP: Record<PadButton, string> = {
  UP: 'ArrowUp', DOWN: 'ArrowDown', LEFT: 'ArrowLeft', RIGHT: 'ArrowRight',
  CROSS: 'KeyZ', CIRCLE: 'KeyX', SQUARE: 'KeyA', TRIANGLE: 'KeyS',
  START: 'Enter', SELECT: 'Backspace',
  L1: 'Digit1', L2: 'Digit2', L3: 'Digit3',
  R1: 'Digit8', R2: 'Digit9', R3: 'Digit0',
};

/** Left/right analog on the keyboard, upstream layout (TGFH / IJKL). */
export const DEFAULT_AXIS_MAP = {
  leftUp: 'KeyT', leftDown: 'KeyG', leftLeft: 'KeyF', leftRight: 'KeyH',
  rightUp: 'KeyI', rightDown: 'KeyK', rightLeft: 'KeyJ', rightRight: 'KeyL',
} as const;

export function formatKey(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const pretty: Record<string, string> = {
    ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    Enter: 'Enter', Backspace: 'Backspace', Space: 'Space',
  };
  return pretty[code] ?? code;
}
