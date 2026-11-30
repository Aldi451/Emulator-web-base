import { useCallback, useEffect, useRef, useState } from 'react';
import {
  exportSettingsJson, importSettingsJson, loadSettings, saveSettings,
  type AppSettings, type Language,
} from '../core/settings';
import { DEFAULT_KEY_MAP, PAD_BUTTONS, formatKey } from '../core/ps2';
import { STANDARD_BUTTON_LABELS, defaultIndexFor } from '../core/gamepad';
import { clearAllData } from '../core/library';
import {
  IconDownload, IconGamepad, IconKeyboard, IconMonitor, IconTrash, IconUpload, IconVolume, IconInfo,
} from './icons';

interface SettingsProps {
  notify: (text: string, kind?: 'info' | 'success' | 'warn' | 'error') => void;
}

const REBINDABLE = PAD_BUTTONS;

export function Settings({ notify }: SettingsProps) {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [listeningFor, setListeningFor] = useState<string | null>(null);
  const [padListeningFor, setPadListeningFor] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const updateGamepad = useCallback((patch: Partial<AppSettings['gamepad']>) => {
    setSettings((prev) => {
      const next = { ...prev, gamepad: { ...prev.gamepad, ...patch } };
      saveSettings(next);
      return next;
    });
  }, []);

  const update = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  // Rebinding: capture the next physical key press.
  useEffect(() => {
    if (!listeningFor) return;
    const handler = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const code = event.code;
      if (code === 'Escape') { setListeningFor(null); return; }
      setSettings((prev) => {
        const next = { ...prev, keyMap: { ...prev.keyMap, [listeningFor]: code } };
        saveSettings(next);
        return next;
      });
      setListeningFor(null);
      notify(`Bound ${listeningFor} → ${formatKey(code)}`, 'success');
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [listeningFor, notify]);

  // Rebinding: capture the next button on the first connected gamepad.
  // Escape cancels; a short arm delay prevents the click from binding itself.
  useEffect(() => {
    if (!padListeningFor) return;
    const started = performance.now();
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (performance.now() - started < 300) return;
      const pads = typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function'
        ? navigator.getGamepads()
        : [];
      for (const pad of pads) {
        if (!pad) continue;
        for (let i = 0; i < pad.buttons.length; i++) {
          const btn = pad.buttons[i];
          if (btn && (btn.pressed || btn.value >= 0.5)) {
            setSettings((prev) => {
              const next = {
                ...prev,
                gamepad: { ...prev.gamepad, map: { ...prev.gamepad.map, [padListeningFor]: i } },
              };
              saveSettings(next);
              return next;
            });
            notify(`Bound ${padListeningFor} → ${STANDARD_BUTTON_LABELS[i] ?? `button ${i}`}`, 'success');
            setPadListeningFor(null);
            return;
          }
        }
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Escape') {
        event.preventDefault();
        setPadListeningFor(null);
      }
    };
    raf = requestAnimationFrame(tick);
    window.addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [padListeningFor, notify]);

  const resetKeyMap = useCallback(() => {
    setSettings((prev) => {
      const next = { ...prev, keyMap: {} };
      saveSettings(next);
      return next;
    });
    notify('Controller map reset to upstream defaults.', 'info');
  }, [notify]);

  const exportSettings = useCallback(() => {
    const blob = new Blob([exportSettingsJson(settings)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'emulator-web-base-settings.json';
    a.click();
    URL.revokeObjectURL(url);
  }, [settings]);

  const importSettings = useCallback((file: File) => {
    void file.text().then((text) => {
      const imported = importSettingsJson(text);
      if (!imported) { notify('That file is not a valid settings export.', 'error'); return; }
      saveSettings(imported);
      setSettings(imported);
      notify('Settings imported.', 'success');
    });
  }, [notify]);

  const keyFor = (button: string) => settings.keyMap[button] ?? DEFAULT_KEY_MAP[button as keyof typeof DEFAULT_KEY_MAP];
  const padIndexFor = (button: string) => settings.gamepad.map[button] ?? defaultIndexFor(button as Parameters<typeof defaultIndexFor>[0]);
  const padLabelFor = (button: string) => {
    const idx = padIndexFor(button);
    return idx === undefined ? 'unbound' : STANDARD_BUTTON_LABELS[idx] ?? `button ${idx}`;
  };

  return (
    <div className="view" aria-label="Settings">
      <div className="view-head">
        <div>
          <h1 className="view-title">Settings</h1>
          <p className="view-desc">Renderer, audio and controller behaviour. Persisted locally in your browser — no account, no cloud.</p>
        </div>
      </div>

      <div className="settings-grid">
        <section className="panel-section">
          <h3><IconMonitor size={17} /> Graphics</h3>
          <p className="hint">Applies when the Play! WebAssembly core (public/engine/Play.wasm) is installed. The demo core renders in software.</p>
          <div className="field">
            <label htmlFor="renderer">GS renderer<small>WebGL2-backed OpenGL is the upstream web default</small></label>
            <select id="renderer" className="input" value={settings.renderer} onChange={(e) => update({ renderer: e.target.value as AppSettings['renderer'] })}>
              <option value="opengl">OpenGL (WebGL2)</option>
              <option value="vulkan">Vulkan (Roadmap)</option>
              <option value="d3d11">Direct3D 11 (Desktop only)</option>
              <option value="null">Null (headless / benchmarks)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="scale">Resolution scale<small>Multiplies internal 640×448 up to 4×</small></label>
            <select id="scale" className="input" value={settings.resolutionScale} onChange={(e) => update({ resolutionScale: Number(e.target.value) as AppSettings['resolutionScale'] })}>
              <option value={1}>1× (native)</option>
              <option value={2}>2× (1280×896)</option>
              <option value={3}>3× (1920×1344)</option>
              <option value={4}>4× (2560×1792)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="vsync">VSync<small>Cap to display refresh</small></label>
            <input id="vsync" type="checkbox" className="toggle" checked={settings.vsync} onChange={(e) => update({ vsync: e.target.checked })} />
          </div>
          <div className="field">
            <label htmlFor="fullscreen">Fullscreen on boot</label>
            <input id="fullscreen" type="checkbox" className="toggle" checked={settings.fullscreenOnBoot} onChange={(e) => update({ fullscreenOnBoot: e.target.checked })} />
          </div>
          <div className="field">
            <label htmlFor="showfps">Show FPS overlay</label>
            <input id="showfps" type="checkbox" className="toggle" checked={settings.showFps} onChange={(e) => update({ showFps: e.target.checked })} />
          </div>
        </section>

        <section className="panel-section">
          <h3><IconVolume size={17} /> Audio</h3>
          <p className="hint">SPU2 output volume. The wasm core mixes at 44100 Hz, like the original console.</p>
          <div className="field">
            <label htmlFor="volume">Volume<small>{settings.volume}%</small></label>
            <input id="volume" type="range" min={0} max={100} value={settings.volume} className="input" onChange={(e) => update({ volume: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label htmlFor="language">Interface language</label>
            <select id="language" className="input" value={settings.language} onChange={(e) => update({ language: e.target.value as Language })}>
              <option value="en">English</option>
              <option value="id">Bahasa Indonesia</option>
            </select>
          </div>
        </section>

        <section className="panel-section" style={{ gridColumn: '1 / -1' }}>
          <h3><IconKeyboard size={17} /> Controller</h3>
          <p className="hint">Click a binding, then press the new key. Defaults mirror the upstream Play! web build (Arrows · Z=✕ X=◯ A=◻ S=△ · Enter=Start · Back=Select · TGFH/IJKL sticks).</p>
          <div className="key-rows">
            {REBINDABLE.map((button) => (
              <div className="key-row" key={button}>
                <span className="btn-name">{button}</span>
                <button
                  className={`rebind-btn${listeningFor === button ? ' listening' : ''}`}
                  onClick={() => setListeningFor(listeningFor === button ? null : button)}
                  aria-label={`Rebind ${button}`}
                >
                  {listeningFor === button ? 'press key…' : formatKey(keyFor(button))}
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="btn btn-sm" onClick={resetKeyMap}>Reset to defaults</button>
            <button className="btn btn-sm" onClick={exportSettings}><IconDownload size={13} /> Export settings</button>
            <button className="btn btn-sm" onClick={() => importRef.current?.click()}><IconUpload size={13} /> Import settings</button>
            <input
              ref={importRef}
              type="file"
              accept="application/json"
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) importSettings(file);
                e.target.value = '';
              }}
            />
          </div>
        </section>

        <section className="panel-section" style={{ gridColumn: '1 / -1' }}>
          <h3><IconGamepad size={17} /> Gamepad (wired &amp; wireless)</h3>
          <p className="hint">Standard-mapping controllers (XInput / Xbox / DualShock 4 / DualSense / most Bluetooth pads) are auto-detected — pair with the OS, no driver needed. Face buttons map to ✕◯◻△ by default; remap any button below. Changes apply live, no reload.</p>
          <div className="field">
            <label htmlFor="gamepad-enabled">Enable gamepad input</label>
            <input id="gamepad-enabled" type="checkbox" className="toggle" checked={settings.gamepad.enabled} onChange={(e) => updateGamepad({ enabled: e.target.checked })} />
          </div>
          <div className="field">
            <label htmlFor="gamepad-stick">Left stick acts as D-pad<small>Digital directions with the deadzone below</small></label>
            <input id="gamepad-stick" type="checkbox" className="toggle" checked={settings.gamepad.leftStickAsDpad} disabled={!settings.gamepad.enabled} onChange={(e) => updateGamepad({ leftStickAsDpad: e.target.checked })} />
          </div>
          <div className="field">
            <label htmlFor="gamepad-deadzone">Stick deadzone<small>{Math.round(settings.gamepad.deadzone * 100)}% — ignore drift inside this radius</small></label>
            <input id="gamepad-deadzone" type="range" min={10} max={90} step={5} value={Math.round(settings.gamepad.deadzone * 100)} disabled={!settings.gamepad.enabled} className="input" onChange={(e) => updateGamepad({ deadzone: Number(e.target.value) / 100 })} />
          </div>
          <div className="key-rows">
            {REBINDABLE.map((button) => (
              <div className="key-row" key={button}>
                <span className="btn-name">{button}</span>
                <button
                  className={`rebind-btn${padListeningFor === button ? ' listening' : ''}`}
                  onClick={() => setPadListeningFor(padListeningFor === button ? null : button)}
                  disabled={!settings.gamepad.enabled}
                  aria-label={`Remap ${button} on the gamepad`}
                >
                  {padListeningFor === button ? 'press pad button…' : padLabelFor(button)}
                </button>
              </div>
            ))}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
            <button className="btn btn-sm" onClick={() => { updateGamepad({ map: {} }); notify('Gamepad map reset to standard layout.', 'info'); }}>Reset to standard layout</button>
          </div>
        </section>

        <section className="panel-section danger-zone">
          <h3><IconTrash size={17} /> Danger zone</h3>
          <p className="hint">Remove every imported game, their save states and cached data from this browser.</p>
          <button className="btn btn-danger btn-sm" onClick={() => {
            if (window.confirm('Erase the entire library and all save states? This cannot be undone.')) {
              void clearAllData().then(() => notify('Library cleared.', 'info'));
            }
          }}>Erase library &amp; saves</button>
        </section>

        <section className="panel-section">
          <h3><IconInfo size={17} /> About</h3>
          <p className="hint" style={{ marginBottom: 10 }}>
            <b>Emulator Web Base</b> is a reimagined, fully client-side web experience for
            <b> Play!</b>, the PlayStation 2 emulator by Jean-Philip Desjardins.
            The emulation core is not redistributed here; see <code className="mono">docs/STUDY.md</code> for the full architecture study
            and <code className="mono">NOTICE</code> for attribution.
          </p>
          <div className="kv"><b>Upstream</b><span>github.com/jpd002/Play- · purei.org</span></div>
          <div className="kv"><b>Web core</b><span>Emscripten + WebGL2 (build it yourself, see NOTICE)</span></div>
          <div className="kv"><b>This app</b><span>Vite · React 19 · TypeScript strict · vitest</span></div>
          <div className="kv"><b>Compatibility</b><span>github.com/jpd002/Play-Compatibility</span></div>
          <div className="kv"><b>License</b><span>MIT (this app) · Play! core: BSD-style (see NOTICE)</span></div>
        </section>
      </div>
    </div>
  );
}
