/**
 * settings.ts — typed, persisted application settings (localStorage).
 * No framework dependencies; safe to import anywhere.
 */

export type RendererKind = 'opengl' | 'vulkan' | 'd3d11' | 'null';
export type Language = 'en' | 'id';

export interface GamepadSettings {
  /** Master switch for the Gamepad API adapter. */
  enabled: boolean;
  /** Left stick registers as a digital D-pad. */
  leftStickAsDpad: boolean;
  /** Left-stick deflection needed before a direction registers (0.1–0.9). */
  deadzone: number;
  /** PS2 button name → standard gamepad button index override. */
  map: Record<string, number>;
  /** 'auto' = first connected pad; otherwise the exact Gamepad.id to prefer. */
  deviceId: string;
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
  /** Gamepad (standard layout) behaviour. */
  gamepad: GamepadSettings;
  /** Master switch for physical keyboard input. */
  keyboardEnabled: boolean;
}

const STORAGE_KEY = 'ewb.settings.v1';

export const DEFAULT_GAMEPAD_SETTINGS: GamepadSettings = {
  enabled: true,
  leftStickAsDpad: true,
  deadzone: 0.45,
  map: {},
  deviceId: 'auto',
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
  keyboardEnabled: true,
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

function mergeGamepad(stored: Partial<AppSettings> | undefined): GamepadSettings {
  const gp = (stored?.gamepad ?? {}) as Partial<GamepadSettings>;
  return {
    enabled: typeof gp.enabled === 'boolean' ? gp.enabled : DEFAULT_GAMEPAD_SETTINGS.enabled,
    leftStickAsDpad: typeof gp.leftStickAsDpad === 'boolean' ? gp.leftStickAsDpad : DEFAULT_GAMEPAD_SETTINGS.leftStickAsDpad,
    deadzone: clampDeadzone(gp.deadzone ?? DEFAULT_GAMEPAD_SETTINGS.deadzone),
    map: sanitizeGamepadMap(gp.map),
    deviceId: typeof gp.deviceId === 'string' && gp.deviceId.length > 0 ? gp.deviceId.slice(0, 128) : 'auto',
  };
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
      keyboardEnabled: typeof parsed.keyboardEnabled === 'boolean' ? parsed.keyboardEnabled : true,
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
      keyboardEnabled: typeof stored.keyboardEnabled === 'boolean' ? stored.keyboardEnabled : true,
    };
  } catch {
    return null;
  }
}
