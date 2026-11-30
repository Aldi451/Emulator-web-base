import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS, mergeControllerSettings, PORT_COUNT,
} from '../core/settings';

describe('mergeControllerSettings', () => {
  it('returns P1 keyboard+auto, P2–P4 inactive for a fresh install', () => {
    const { ports } = mergeControllerSettings(undefined);
    expect(ports).toHaveLength(PORT_COUNT);
    expect(ports[0]).toEqual({ enabled: true, keyboard: true, gamepad: 'auto' });
    expect(ports.slice(1).every((p) => !p.enabled && !p.keyboard)).toBe(true);
  });

  it('migrates legacy flat keyboard/gamepad settings into P1', () => {
    const legacy = { keyboardEnabled: false, gamepad: { enabled: true, deviceId: '0666-pro-controller' } };
    const { ports } = mergeControllerSettings(legacy as never);
    expect(ports[0]).toEqual({ enabled: true, keyboard: false, gamepad: '0666-pro-controller' });
    expect(ports.slice(1).every((p) => p.gamepad === 'off')).toBe(true);
  });

  it('migrates legacy gamepad.enabled=false to P1 with no pad', () => {
    const legacy = { gamepad: { enabled: false, map: {} } };
    const { ports } = mergeControllerSettings(legacy as never);
    expect(ports[0].gamepad).toBe('off');
    expect(ports[0].keyboard).toBe(true);
  });

  it('keeps a valid stored port array verbatim (sanitised)', () => {
    const stored = {
      controller: {
        ports: [
          { enabled: true, keyboard: false, gamepad: 'pad-x' },
          { enabled: true, keyboard: true, gamepad: 'off' },
          { enabled: false, keyboard: true, gamepad: 'auto' }, // disabled but keyboard flag kept
          { enabled: true, keyboard: false, gamepad: 'auto' },
        ],
      },
    };
    const { ports } = mergeControllerSettings(stored as never);
    expect(ports[0]).toEqual({ enabled: true, keyboard: false, gamepad: 'pad-x' });
    expect(ports[1]).toEqual({ enabled: true, keyboard: true, gamepad: 'off' });
    expect(ports[3].gamepad).toBe('auto');
  });

  it('falls back to defaults when the stored array is malformed', () => {
    const stored = { controller: { ports: [{ enabled: true }] } };
    const { ports } = mergeControllerSettings(stored as never);
    expect(ports[0]).toEqual({ enabled: true, keyboard: true, gamepad: 'auto' });
  });

  it('sanitizes junk port fields', () => {
    const stored = {
      controller: {
        ports: [
          { enabled: 'yes', keyboard: 1, gamepad: 42 },
          { enabled: true, keyboard: true, gamepad: 'auto' },
          { enabled: false, keyboard: false, gamepad: 'off' },
          { enabled: false, keyboard: false, gamepad: 'off' },
        ],
      },
    };
    const { ports } = mergeControllerSettings(stored as never);
    expect(ports[0]).toEqual({ enabled: false, keyboard: false, gamepad: 'off' });
    expect(ports[1].enabled).toBe(true);
  });
});

describe('DEFAULT_SETTINGS', () => {
  it('ships with a single active port (P1) by default', () => {
    expect(DEFAULT_SETTINGS.controller.ports[0].enabled).toBe(true);
    expect(DEFAULT_SETTINGS.controller.ports.filter((p) => p.enabled)).toHaveLength(1);
  });
});
