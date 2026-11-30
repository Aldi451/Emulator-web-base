import { describe, expect, it } from 'vitest';
import {
  computePressedButtons, describeGamepad, diffButtonSets, firstActiveGamepad,
  GAMEPAD_BUTTON_MAP, type GamepadLike,
} from '../core/gamepad';
import type { PadButton } from '../core/ps2';

function mockPad(overrides: Partial<GamepadLike> = {}): GamepadLike {
  return {
    connected: true,
    id: '054c-0ce6-Wireless Controller',
    mapping: 'standard',
    buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })),
    axes: [0, 0, 0, 0],
    ...overrides,
  };
}

function withButton(pad: GamepadLike, index: number, value: number): GamepadLike {
  const buttons = pad.buttons.slice();
  buttons[index] = { pressed: value >= 0.5, value };
  return { ...pad, buttons };
}

describe('computePressedButtons', () => {
  it('maps the standard face buttons', () => {
    let pad = mockPad();
    const cases: Array<[number, PadButton]> = [
      [0, 'CROSS'], [1, 'CIRCLE'], [2, 'SQUARE'], [3, 'TRIANGLE'],
    ];
    for (const [index, button] of cases) {
      pad = withButton(mockPad(), index, 1);
      expect(computePressedButtons(pad)).toContain(button);
    }
  });

  it('maps shoulders, triggers, start/select and L3/R3', () => {
    const cases: Array<[number, PadButton]> = [
      [4, 'L1'], [5, 'R1'], [6, 'L2'], [7, 'R2'],
      [8, 'SELECT'], [9, 'START'], [10, 'L3'], [11, 'R3'],
    ];
    for (const [index, button] of cases) {
      const pad = withButton(mockPad(), index, 1);
      expect(computePressedButtons(pad)).toContain(button);
    }
  });

  it('ignores sub-threshold analog triggers', () => {
    const pad = withButton(mockPad(), 6, 0.3);
    expect(computePressedButtons(pad)).not.toContain('L2');
    const pressed = withButton(mockPad(), 6, 0.7);
    expect(computePressedButtons(pressed)).toContain('L2');
  });

  it('maps the D-pad buttons', () => {
    const cases: Array<[number, PadButton]> = [
      [12, 'UP'], [13, 'DOWN'], [14, 'LEFT'], [15, 'RIGHT'],
    ];
    for (const [index, button] of cases) {
      const pad = withButton(mockPad(), index, 1);
      expect(computePressedButtons(pad).has(button)).toBe(true);
    }
  });

  it('maps the left stick to a digital D-pad with deadzone', () => {
    expect(computePressedButtons(mockPad({ axes: [-0.9, 0, 0, 0] })).has('LEFT')).toBe(true);
    expect(computePressedButtons(mockPad({ axes: [0.9, 0, 0, 0] })).has('RIGHT')).toBe(true);
    expect(computePressedButtons(mockPad({ axes: [0, -0.9, 0, 0] })).has('UP')).toBe(true);
    expect(computePressedButtons(mockPad({ axes: [0, 0.9, 0, 0] })).has('DOWN')).toBe(true);
    // Inside the deadzone → nothing.
    expect(computePressedButtons(mockPad({ axes: [0.3, -0.3, 0, 0] })).size).toBe(0);
  });

  it('ignores the right stick (no analog path in the engine)', () => {
    expect(computePressedButtons(mockPad({ axes: [0, 0, 0.9, 0.9] })).size).toBe(0);
  });

  it('never emits Guide/Home or touchpad (no PS2 equivalent)', () => {
    let pad = withButton(mockPad(), 16, 1);
    pad = withButton(pad, 17, 1);
    expect(computePressedButtons(pad).size).toBe(0);
    expect(GAMEPAD_BUTTON_MAP[16]).toBeUndefined();
    expect(GAMEPAD_BUTTON_MAP[17]).toBeUndefined();
  });
});

describe('firstActiveGamepad', () => {
  it('returns the first connected pad', () => {
    const pads = [null, mockPad({ id: 'a' }), mockPad({ id: 'b' })];
    expect(firstActiveGamepad(pads)?.id).toBe('a');
  });

  it('skips disconnected pads and returns null when none are active', () => {
    expect(firstActiveGamepad([mockPad({ connected: false }), null])).toBeNull();
    expect(firstActiveGamepad([])).toBeNull();
  });
});

describe('describeGamepad', () => {
  it('strips vendor/product hex prefixes', () => {
    expect(describeGamepad('054c-0ce6-Wireless Controller')).toBe('Wireless Controller');
  });

  it('falls back to "Gamepad" for empty/garbage ids and caps length', () => {
    expect(describeGamepad('---')).toBe('Gamepad');
    expect(describeGamepad('x'.repeat(200)).length).toBeLessThanOrEqual(48);
  });
});

describe('diffButtonSets', () => {
  it('emits press and release transitions only for changed buttons', () => {
    const prev = new Set<PadButton>(['CROSS', 'START']);
    const next = new Set<PadButton>(['START', 'CIRCLE']);
    const transitions = diffButtonSets(prev, next);
    expect(transitions).toContainEqual({ button: 'CIRCLE', pressed: true });
    expect(transitions).toContainEqual({ button: 'CROSS', pressed: false });
    expect(transitions).toHaveLength(2);
  });

  it('returns an empty array when nothing changed', () => {
    const held = new Set<PadButton>(['TRIANGLE']);
    expect(diffButtonSets(held, new Set(held))).toEqual([]);
  });
});
