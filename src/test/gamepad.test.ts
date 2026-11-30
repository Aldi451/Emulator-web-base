import { describe, expect, it } from 'vitest';
import {
  computePressedButtons, describeGamepad, diffButtonSets, firstActiveGamepad,
  buildEffectiveIndexMap, defaultIndexFor, pickPreferredPad, assignPadsToPorts,
  GAMEPAD_BUTTON_MAP, STANDARD_BUTTON_LABELS, type GamepadLike,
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

describe('buildEffectiveIndexMap', () => {
  it('returns the standard layout when there are no overrides', () => {
    expect(buildEffectiveIndexMap({})).toEqual([...GAMEPAD_BUTTON_MAP]);
  });

  it('moves a button to an override index and keeps the rest standard', () => {
    const map = buildEffectiveIndexMap({ CROSS: 5 /* onto RB's slot */ });
    expect(map[5]).toBe('CROSS');
    expect(map[0]).toBeUndefined(); // ✕ left its default slot
  });

  it('an override wins the target slot, detaching the previous occupant', () => {
    const map = buildEffectiveIndexMap({ L2: 0 });
    expect(map[0]).toBe('L2');
    expect(defaultIndexFor('L2')).toBe(6);
    expect(map[6]).toBeUndefined();
  });

  it('ignores unknown buttons and out-of-range indices', () => {
    expect(buildEffectiveIndexMap({ NOT_A_BUTTON: 2, CROSS: -1, CIRCLE: 99 }))
      .toEqual([...GAMEPAD_BUTTON_MAP]);
  });
});

describe('computePressedButtons with options', () => {
  it('honours a remapped button index', () => {
    const pad = withButton(mockPad(), 2, 1); // X pressed
    expect(computePressedButtons(pad, { map: { CROSS: 2 } }).has('CROSS')).toBe(true);
    // …and the default index 0 no longer triggers CROSS.
    expect(computePressedButtons(withButton(mockPad(), 0, 1), { map: { CROSS: 2 } }).has('CROSS')).toBe(false);
  });

  it('respects the deadzone option for the left stick', () => {
    const pad = mockPad({ axes: [-0.5, 0, 0, 0] });
    expect(computePressedButtons(pad, { stickAsDpad: true, deadzone: 0.3 }).has('LEFT')).toBe(true);
    expect(computePressedButtons(pad, { stickAsDpad: true, deadzone: 0.6 }).has('LEFT')).toBe(false);
  });

  it('can disable the left-stick D-pad entirely', () => {
    const pad = mockPad({ axes: [-0.9, 0, 0, 0] });
    expect(computePressedButtons(pad, { stickAsDpad: false }).has('LEFT')).toBe(false);
  });

  it('has a label for every mapped standard index', () => {
    GAMEPAD_BUTTON_MAP.forEach((button, index) => {
      expect(STANDARD_BUTTON_LABELS[index], `index ${index} (${button ?? 'ignored'})`).toBeTruthy();
    });
  });
});

describe('pickPreferredPad', () => {
  const a = mockPad({ id: 'pad-a' });
  const b = mockPad({ id: 'pad-b' });

  it("'auto' picks the first connected pad", () => {
    expect(pickPreferredPad([null, a, b], 'auto')?.id).toBe('pad-a');
  });

  it('prefers the explicitly stored device id when it is connected', () => {
    expect(pickPreferredPad([a, b], 'pad-b')?.id).toBe('pad-b');
  });

  it('falls back to the first connected pad when the stored one is missing (e.g. Android id swap)', () => {
    expect(pickPreferredPad([a, b], 'pad-gone')?.id).toBe('pad-a');
  });

  it('skips disconnected pads when applying the stored preference', () => {
    const gone = mockPad({ id: 'pad-x', connected: false });
    expect(pickPreferredPad([gone, a], 'pad-x')?.id).toBe('pad-a');
  });

  it('returns null when nothing is connected', () => {
    expect(pickPreferredPad([null, mockPad({ connected: false })], 'auto')).toBeNull();
  });
});

describe('assignPadsToPorts', () => {
  const a = mockPad({ id: 'pad-a' });
  const b = mockPad({ id: 'pad-b' });
  const ports = (list: Array<{ enabled: boolean; gamepad: string }>) => list;

  it('assigns nothing to disabled or empty ports', () => {
    const out = assignPadsToPorts([a, b], ports([
      { enabled: false, gamepad: 'auto' },
      { enabled: true, gamepad: 'off' },
    ]));
    expect(out).toEqual([null, null]);
  });

  it('auto ports take the first free connected pad, in port order', () => {
    const out = assignPadsToPorts([a, b], ports([
      { enabled: true, gamepad: 'auto' },
      { enabled: true, gamepad: 'auto' },
      { enabled: true, gamepad: 'auto' },
    ]));
    expect(out.map((p) => p?.id ?? null)).toEqual(['pad-a', 'pad-b', null]);
  });

  it('explicit id binding wins, and auto ports skip claimed pads', () => {
    const out = assignPadsToPorts([a, b], ports([
      { enabled: true, gamepad: 'auto' },   // pad-a & pad-b in play; P2's explicit claim on pad-a wins
      { enabled: true, gamepad: 'pad-a' },  // explicit — takes pad-a
      { enabled: true, gamepad: 'auto' },   // nothing left to claim
    ]));
    expect(out.map((p) => p?.id ?? null)).toEqual(['pad-b', 'pad-a', null]);
  });

  it('an explicit pad already claimed by a lower port cannot be double-booked', () => {
    const out = assignPadsToPorts([a], ports([
      { enabled: true, gamepad: 'pad-a' },
      { enabled: true, gamepad: 'pad-a' },
    ]));
    expect(out.map((p) => p?.id ?? null)).toEqual(['pad-a', null]);
  });

  it('a missing explicit pad resolves to null (status shows as not connected)', () => {
    const out = assignPadsToPorts([a], ports([{ enabled: true, gamepad: 'pad-gone' }]));
    expect(out).toEqual([null]);
  });

  it('ignores disconnected pads during auto assignment', () => {
    const gone = mockPad({ id: 'pad-gone', connected: false });
    const out = assignPadsToPorts([gone, a], ports([{ enabled: true, gamepad: 'auto' }]));
    expect(out[0]?.id).toBe('pad-a');
  });
});
