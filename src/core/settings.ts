/**
 * settings.ts — typed, persisted application settings (localStorage).
 * No framework dependencies; safe to import anywhere.
 */

export type RendererKind = 'opengl' | 'vulkan' | 'd3d11' | 'null';
export type Language = 'en' | 'id';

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
}

const STORAGE_KEY = 'ewb.settings.v1';

export const DEFAULT_SETTINGS: AppSettings = {
  renderer: 'opengl',
  resolutionScale: 1,
  vsync: true,
  volume: 80,
  language: 'en',
  fullscreenOnBoot: false,
  showFps: true,
  keyMap: {},
};

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      keyMap: { ...(parsed.keyMap ?? {}) },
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
    return { ...DEFAULT_SETTINGS, ...(parsed.settings as Partial<AppSettings>) };
  } catch {
    return null;
  }
}
