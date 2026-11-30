/**
 * settings.ts — typed, persisted application settings (localStorage).
 * No framework dependencies; safe to import anywhere.
 */

export type RendererKind = 'opengl' | 'vulkan' | 'd3d11' | 'null';
export type Language = 'en' | 'id';

export interface GamepadSettings {
  /** Left stick registers as a digital D-pad. */
  leftStickAsDpad: boolean;
  /** Left-stick deflection needed before a direction registers (0.1–0.9). */
  deadzone: number;
  /** PS2 button name → standard gamepad button index override. */
  map: Record<string, number>;
}

export type GamepadPortChoice = 'off' | 'auto' | (string & {});
/** PS2-style controller port. Ports are 0-indexed internally, shown as P1–P4. */
export interface PadPort {
  /** Master checklist switch — is a player sitting at this port? */
  enabled: boolean;
  /** Physical keyboard drives this port. */
  keyboard: boolean;
  /** 'off' | 'auto' (first unclaimed connected pad) | exact Gamepad.id */
  gamepad: GamepadPortChoice;
}

export const PORT_COUNT = 4;

export interface ControllerSettings {
  /** Exactly PORT_COUNT entries, port 0 = Player 1. */
  ports: PadPort[];
}

export interface AppSettings {
  renderer: RendererKind;
  resolutionScale: 1 | 2 | 3 | 4;
  vsync: boolean;
  volume: number; // 0..100
  language: Language;
  fullscreenOnBoot: boolean;
  showFps: boolean;
  /** Keyboard code per PS2 button. */
  keyMap: Record<string, string>;
  /** Gamepad tuning shared by every port (standard layout). */
  gamepad: GamepadSettings;
  /** Per-port controller assignment — the "how many players" checklist. */
  controller: ControllerSettings;
}

const STORAGE_KEY = 'ewb.settings.v1';

export const DEFAULT_GAMEPAD_SETTINGS: GamepadSettings = {
  leftStickAsDpad: true,
  deadzone: 0.45,
  map: {},
};

export function defaultPorts(): PadPort[] {
  return [
    { enabled: true, keyboard: true, gamepad: 'auto' },
    { enabled: false, keyboard: false, gamepad: 'auto' },
    { enabled: false, keyboard: false, gamepad: 'auto' },
    { enabled: false, keyboard: false, gamepad: 'auto' },
  ];
}

export const DEFAULT_CONTROLLER_SETTINGS: ControllerSettings = {
  ports: defaultPorts(),
};

export const DEFAULT_SETTINGS: AppSettings = {
  renderer: 'opengl',
  resolutionScale: 1,
  vsync: true,
  volume: 80,
  language: 'en',
  fullscreenOnBoot: false,
  showFps: true,
  keyMap: {},
  gamepad: { ...DEFAULT_GAMEPAD_SETTINGS, map: {} },
  controller: { ports: defaultPorts() },
};

function clampDeadzone(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return DEFAULT_GAMEPAD_SETTINGS.deadzone;
  return Math.min(0.9, Math.max(0.1, n));
}

function sanitizeGamepadMap(map: unknown): Record<string, number> {
  if (!map || typeof map !== 'object') return {};
  const out: Record<string, number> = {};
  for (const [button, index] of Object.entries(map as Record<string, unknown>)) {
    const i = Number(index);
    if (Number.isInteger(i) && i >= 0 && i < 64) out[button] = i;
  }
  return out;
}

/** Legacy fields from builds ≤ gamepad-settings (enabled / deviceId toggles). */
interface LegacyGamepad extends Partial<GamepadSettings> {
  enabled?: boolean;
  deviceId?: string;
}

function mergeGamepad(stored: Partial<AppSettings> | undefined): GamepadSettings {
  const gp = (stored?.gamepad ?? {}) as LegacyGamepad;
  return {
    leftStickAsDpad: typeof gp.leftStickAsDpad === 'boolean' ? gp.leftStickAsDpad : DEFAULT_GAMEPAD_SETTINGS.leftStickAsDpad,
    deadzone: clampDeadzone(gp.deadzone ?? DEFAULT_GAMEPAD_SETTINGS.deadzone),
    map: sanitizeGamepadMap(gp.map),
  };
}

function sanitizePort(raw: unknown): PadPort | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<PadPort>;
  return {
    enabled: typeof p.enabled === 'boolean' ? p.enabled : false,
    keyboard: typeof p.keyboard === 'boolean' ? p.keyboard : false,
    gamepad: typeof p.gamepad === 'string' && p.gamepad.length > 0 ? p.gamepad.slice(0, 128) : 'off',
  };
}

/**
 * Resolve the 4 controller ports, migrating legacy flat settings when needed:
 * keyboardEnabled=false → P1 keyboard off; gamepad.enabled=false → P1 pad off;
 * gamepad.deviceId → P1 preferred pad id.
 */
export function mergeControllerSettings(stored: Partial<AppSettings> | undefined): ControllerSettings {
  const ports = stored?.controller?.ports;
  if (Array.isArray(ports) && ports.length === PORT_COUNT) {
    const cleaned = ports.map(sanitizePort);
    if (cleaned.every((p): p is PadPort => p !== null)) {
      return { ports: cleaned };
    }
  }
  // Legacy migration.
  const legacy = stored as (Partial<AppSettings> & { keyboardEnabled?: boolean }) | undefined;
  const gp = (stored?.gamepad ?? {}) as LegacyGamepad;
  const portsOut = defaultPorts().map((p) => ({ ...p, enabled: false, keyboard: false, gamepad: 'off' as GamepadPortChoice }));
  portsOut[0] = {
    enabled: true,
    keyboard: legacy?.keyboardEnabled !== false,
    gamepad: gp.enabled === false ? 'off' : (typeof gp.deviceId === 'string' && gp.deviceId ? gp.deviceId : 'auto'),
  };
  return { ports: portsOut };
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      keyMap: { ...(parsed.keyMap ?? {}) },
      gamepad: mergeGamepad(parsed),
      controller: mergeControllerSettings(parsed),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch (err) {
    console.warn('[settings] failed to persist:', err);
  }
  // Let always-mounted views (Player) pick up rebinds without a reload.
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('ewb:settings-changed'));
  }
}

export function exportSettingsJson(settings: AppSettings): string {
  return JSON.stringify({ app: 'emulator-web-base', version: 1, settings }, null, 2);
}

export function importSettingsJson(json: string): AppSettings | null {
  try {
    const parsed = JSON.parse(json);
    if (!parsed || typeof parsed !== 'object' || !parsed.settings) return null;
    const stored = parsed.settings as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...stored,
      keyMap: { ...(stored.keyMap ?? {}) },
      gamepad: mergeGamepad(stored),
      controller: mergeControllerSettings(stored),
    };
  } catch {
    return null;
  }
}
