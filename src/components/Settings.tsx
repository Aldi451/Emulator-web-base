import { useCallback, useEffect, useRef, useState } from 'react';
import {
  exportSettingsJson, importSettingsJson, loadSettings, saveSettings,
  type AppSettings, type Language,
} from '../core/settings';
import { DEFAULT_KEY_MAP, PAD_BUTTONS, formatKey } from '../core/ps2';
import { STANDARD_BUTTON_LABELS, defaultIndexFor, describeGamepad } from '../core/gamepad';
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

  // Live list of connected pads for the device picker (auto-refresh on plug/unplug + Refresh button).
  const [connectedPads, setConnectedPads] = useState<{ id: string; name: string; mapping: string }[]>([]);
  const refreshPads = useCallback(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      setConnectedPads([]);
      return;
    }
    try {
      setConnectedPads(
        Array.from(navigator.getGamepads())
          .filter((p): p is Gamepad => !!p && p.connected)
          .map((p) => ({ id: p.id, name: describeGamepad(p.id), mapping: p.mapping || 'none' })),
      );
    } catch {
      setConnectedPads([]);
    }
  }, []);
  useEffect(() => {
    refreshPads();
    window.addEventListener('gamepadconnected', refreshPads);
    window.addEventListener('gamepaddisconnected', refreshPads);
    return () => {
      window.removeEventListener('gamepadconnected', refreshPads);
      window.removeEventListener('gamepaddisconnected', refreshPads);
    };
  }, [refreshPads]);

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

  const updatePort = useCallback((index: number, patch: Partial<AppSettings['controller']['ports'][number]>) => {
    setSettings((prev) => {
      const ports = prev.controller.ports.map((p, i) => (i === index ? { ...p, ...patch } : p));
      const next = { ...prev, controller: { ports } };
      saveSettings(next);
      return next;
    });
  }, []);

  const activePlayerCount = settings.controller.ports.filter(
    (p) => p.enabled && (p.keyboard || p.gamepad !== 'off'),
  ).length;
  const activePortNames = settings.controller.ports
    .map((p, i) => (p.enabled && (p.keyboard || p.gamepad !== 'off') ? `P${i + 1}` : null))
    .filter(Boolean)
    .join(' ');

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
          <h3><IconGamepad size={17} /> Controller — ports &amp; players</h3>
          <p className="hint">Check which ports have a player in front of them — like the ports on the back of a console. Each active port can be driven by the keyboard, a gamepad, or both. Ports are assigned in order P1 → P4; an &ldquo;Auto&rdquo; pad goes to the first free port. Saves apply live — no reload. Android works the same way via the OS gamepad subsystem.</p>

          <div className="port-rows" role="group" aria-label="Active controller ports">
            {settings.controller.ports.map((port, i) => {
              const portActive = port.enabled && (port.keyboard || port.gamepad !== 'off');
              const connectedIds = connectedPads.map((p) => p.id);
              const storedMissing = port.gamepad !== 'off' && port.gamepad !== 'auto' && !connectedIds.includes(port.gamepad);
              const status = !port.enabled
                ? 'inactive'
                : [
                    port.keyboard ? 'keyboard' : null,
                    port.gamepad === 'off' ? null : port.gamepad === 'auto' ? 'pad · auto' : storedMissing ? 'pad · not connected' : 'pad · bound',
                  ].filter(Boolean).join(' + ') || 'nothing assigned';
              return (
                <div className={`port-row${portActive ? ' active' : ''}`} key={i}>
                  <label className="port-check" title={`Toggle P${i + 1} active or inactive`}>
                    <input
                      type="checkbox"
                      className="toggle"
                      checked={port.enabled}
                      onChange={(e) => updatePort(i, { enabled: e.target.checked })}
                      aria-label={`Player ${i + 1} active`}
                    />
                    <span className="port-num">P{i + 1}</span>
                  </label>
                  <button
                    className={`kbd-toggle${port.keyboard ? ' on' : ''}`}
                    disabled={!port.enabled}
                    onClick={() => updatePort(i, { keyboard: !port.keyboard })}
                    aria-pressed={port.keyboard}
                    title="This port responds to the physical keyboard"
                  >
                    <IconKeyboard size={13} /> Keyboard
                  </button>
                  <select
                    className="input port-pad-select"
                    value={port.gamepad}
                    disabled={!port.enabled}
                    onChange={(e) => updatePort(i, { gamepad: e.target.value })}
                    aria-label={`Gamepad for player ${i + 1}`}
                    title="Which pad drives this port"
                  >
                    <option value="off">No pad</option>
                    <option value="auto">Pad · Auto (first free)</option>
                    {connectedPads.map((pad) => (
                      <option key={pad.id} value={pad.id}>{pad.name}{pad.mapping !== 'standard' ? ' (non-standard)' : ''}</option>
                    ))}
                    {storedMissing && <option value={port.gamepad}>Saved pad — not connected</option>}
                  </select>
                  <span className={`port-status${portActive ? ' on' : ''}`}>{status}</span>
                </div>
              );
            })}
          </div>
          <p className="ports-summary" role="status">
            Active players: <b>{activePlayerCount}</b>{activePlayerCount > 0 ? ` — ${activePortNames}` : ' — checklist a port and assign at least one input'}
            {connectedPads.length === 0 && <> · no pads detected — pair a controller, then <button className="linklike" onClick={refreshPads}>Refresh</button></>}
          </p>

          <h4 className="subhead"><IconKeyboard size={14} /> Keyboard bindings</h4>
          <p className="hint">Click a binding, then press the new key. Defaults mirror the upstream Play! web build (Arrows · Z=✕ X=◯ A=◻ S=△ · Enter=Start · Backspace=Select). Esc cancels.</p>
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

          <h4 className="subhead"><IconGamepad size={14} /> Gamepad tuning</h4>
          <p className="hint">Shared by every pad-driven port. Face buttons map to ✕◯◻△ by default; remap any button below by pressing it on the pad (Esc cancels).</p>
          <div className="field">
            <label htmlFor="gamepad-stick">Left stick acts as D-pad<small>Digital directions with the deadzone below</small></label>
            <input id="gamepad-stick" type="checkbox" className="toggle" checked={settings.gamepad.leftStickAsDpad} onChange={(e) => updateGamepad({ leftStickAsDpad: e.target.checked })} />
          </div>
          <div className="field">
            <label htmlFor="gamepad-deadzone">Stick deadzone<small>{Math.round(settings.gamepad.deadzone * 100)}% — ignore drift inside this radius</small></label>
            <input id="gamepad-deadzone" type="range" min={10} max={90} step={5} value={Math.round(settings.gamepad.deadzone * 100)} className="input" onChange={(e) => updateGamepad({ deadzone: Number(e.target.value) / 100 })} />
          </div>
          <div className="key-rows">
            {REBINDABLE.map((button) => (
              <div className="key-row" key={button}>
                <span className="btn-name">{button}</span>
                <button
                  className={`rebind-btn${padListeningFor === button ? ' listening' : ''}`}
                  onClick={() => setPadListeningFor(padListeningFor === button ? null : button)}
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
