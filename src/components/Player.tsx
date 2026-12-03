import { useCallback, useEffect, useRef, useState } from 'react';
import { loadSettings } from '../core/settings';
import { DEFAULT_KEY_MAP, PAD_BUTTONS, PAD_GLYPHS, formatKey, type PadButton } from '../core/ps2';
import {
  assignPadsToPorts, computePressedButtons, describeGamepad, diffButtonSets,
} from '../core/gamepad';
import { PORT_COUNT, type ControllerSettings } from '../core/settings';
import { createEngine } from '../engine';
import { DemoEngine } from '../engine/DemoEngine';
import type { EmulatorEngine, EngineStatus } from '../engine/types';
import { formatEngineLog } from '../engine/types';
import {
  getGame, listGames, touchLastPlayed, listSaveSlots, saveSlot, type LibraryGame, type SaveSlot,
} from '../core/library';
import {
  IconCamera, IconCopy, IconFullscreen, IconLoad, IconPause, IconPlay, IconRefresh,
  IconSave, IconTerminal, IconTrash, IconGamepad,
} from './icons';

export interface BootRequest {
  gameId: string;
  nonce: number;
}

interface PlayerProps {
  bootRequest: BootRequest | null;
  notify: (text: string, kind?: 'info' | 'success' | 'warn' | 'error') => void;
  onEngineInfo?: (kind: 'demo' | 'wasm' | null, name: string) => void;
}

const SLOT_COUNT = 4;
const EMPTY_PAD_SET: ReadonlySet<PadButton> = new Set();

export function Player({ bootRequest, notify, onEngineInfo }: PlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<EmulatorEngine | null>(null);
  const logRef = useRef<HTMLDivElement>(null);

  const [status, setStatus] = useState<EngineStatus>('idle');
  const [currentGame, setCurrentGame] = useState<LibraryGame | null>(null);
  const [fps, setFps] = useState(0);
  const [frame, setFrame] = useState(0);
  const [log, setLog] = useState<string[]>([]);
  const [logOpen, setLogOpen] = useState(true);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [slots, setSlots] = useState<SaveSlot[]>([]);
  const [quickBoot, setQuickBoot] = useState<LibraryGame[]>([]);
  const [pressed, setPressed] = useState<Set<PadButton>>(new Set());

  const appendLog = useCallback((line: string, level: 'info' | 'warn' | 'error') => {
    setLog((prev) => [...prev.slice(-199), formatEngineLog({ time: Date.now(), level, text: line })]);
  }, []);

  const pushLog = useCallback((entry: { time: number; level: 'info' | 'warn' | 'error'; text: string }) => {
    setLog((prev) => [...prev.slice(-199), formatEngineLog(entry)]);
  }, []);

  // ------------------------------------------------------------- engine boot
  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;

    void createEngine('auto', {
      onStatus: (s) => { if (!cancelled) setStatus(s); },
      onLog: (entry) => { if (!cancelled) pushLog(entry); },
    }).then(async (engine) => {
      if (cancelled) { engine.dispose(); return; }
      engineRef.current = engine;
      let ok = await engine.init(canvas);
      if (!ok && engine.kind === 'wasm') {
        // The wasm glue loaded but the module failed (or was an HTML fallback) —
        // never leave a half-dead engine registered; swap in the demo core.
        appendLog('Play! WebAssembly core failed to start — switching to the demo core.', 'warn');
        engine.dispose();
        const demo = new DemoEngine({
          onStatus: (s) => { if (!cancelled) setStatus(s); },
          onLog: (entry) => { if (!cancelled) pushLog(entry); },
        });
        if (cancelled) { demo.dispose(); return; }
        engineRef.current = demo;
        ok = await demo.init(canvas);
        if (cancelled) return;
        if (ok) {
          onEngineInfo?.(demo.kind, demo.displayName);
          appendLog(`Engine online: ${demo.displayName} (wasm fallback)`, 'info');
          return;
        }
      }
      if (!ok) {
        engineRef.current = null;
        appendLog('Engine failed to initialise.', 'error');
        setStatus('error');
        onEngineInfo?.(null, 'unavailable');
        return;
      }
      onEngineInfo?.(engine.kind, engine.displayName);
      appendLog(`Engine online: ${engine.displayName}`, 'info');
    });

    return () => {
      cancelled = true;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-scroll log.
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [log, logOpen]);

  // FPS polling (500ms) — works uniformly for demo and wasm cores.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const engine = engineRef.current;
      if (!engine) return;
      const stats = engine.stats();
      setFps(stats.fps);
      setFrame(stats.frame);
    }, 500);
    return () => window.clearInterval(timer);
  }, []);

  // Quick-boot suggestions when idle.
  useEffect(() => {
    if (status === 'idle') {
      void listGames().then((g) => setQuickBoot(g.slice(0, 3))).catch(() => setQuickBoot([]));
    }
  }, [status]);

  // ------------------------------------------------------------- game booting
  const bootGame = useCallback(async (gameId: string) => {
    const engine = engineRef.current;
    if (!engine) { notify('Engine is still starting…', 'warn'); return; }
    const game = await getGame(gameId);
    if (!game) { notify('Game not found in library.', 'error'); return; }
    if (engine.kind === 'demo') {
      // Honest guard: the demo core cannot execute PS2 software. Fake-booting
      // would be indistinguishable from a working game and confuse everyone.
      const msg = `"${game.fileName}" needs the Play! WebAssembly core (public/engine/Play.js + Play.wasm), which is not visible to this build. The demo core only plays the built-in attract mode. Build the core per README → "Enable the real Play! WebAssembly core". If setup-engine.bat already printed SELESAI, run.bat must be re-run (it rebuilds the app so the core is copied into dist/) — an already-open app keeps serving the old build.`;
      appendLog(`Boot refused: ${msg}`, 'error');
      notify('Game asli butuh Play! WASM core. Kalau setup-engine.bat sudah SELESAI: TUTUP jendela hitam run.bat, lalu double-click run.bat lagi (aplikasi harus di-build ulang).', 'error');
      return;
    }
    setCurrentGame(game);
    try {
      if (game.kind === 'elf') {
        const data = new Uint8Array(await game.file.arrayBuffer());
        appendLog(`Booting ELF: ${game.fileName}`, 'info');
        await engine.bootElf(game.fileName, data);
      } else {
        appendLog(`Mounting disc: ${game.fileName}`, 'info');
        await engine.bootDisc(game.fileName, game.file);
      }
      void touchLastPlayed(game.id);
    } catch (err) {
      appendLog(`Boot failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
      notify('Boot failed — see console log.', 'error');
    }
  }, [appendLog, notify]);

  useEffect(() => {
    if (bootRequest) void bootGame(bootRequest.gameId);
  }, [bootRequest, bootGame]);

  // ------------------------------------------------------------- save states
  const refreshSlots = useCallback(async (gameId: string) => {
    try { setSlots(await listSaveSlots(gameId)); } catch { setSlots([]); }
  }, []);

  useEffect(() => {
    if (slotsOpen && currentGame) void refreshSlots(currentGame.id);
  }, [slotsOpen, currentGame, refreshSlots]);

  const onSaveSlot = useCallback(async (slot: number) => {
    const engine = engineRef.current;
    if (!engine || !currentGame) return;
    try {
      const state = await engine.saveState();
      const screenshot = engine.screenshot();
      await saveSlot({
        id: `${currentGame.id}:${slot}`,
        gameId: currentGame.id,
        slot,
        createdAt: Date.now(),
        screenshot,
        state,
      });
      notify(`Saved to slot ${slot}.`, 'success');
      await refreshSlots(currentGame.id);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed.', 'error');
    }
  }, [currentGame, notify, refreshSlots]);

  const onLoadSlot = useCallback(async (slot: number) => {
    const engine = engineRef.current;
    if (!engine || !currentGame) return;
    const slotData = slots.find((s) => s.slot === slot);
    if (!slotData) { notify(`Slot ${slot} is empty.`, 'warn'); return; }
    try {
      await engine.loadState(slotData.state);
      notify(`Loaded slot ${slot}.`, 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Load failed.', 'error');
    }
  }, [currentGame, notify, slots]);

  // ------------------------------------------------------------- controls
  // Live key map — rebinds in Settings apply without a reload.
  const buildKeyMap = useCallback(() => {
    const settings = loadSettings();
    const map: Record<string, string> = { ...DEFAULT_KEY_MAP };
    for (const [button, code] of Object.entries(settings.keyMap)) {
      if (code) map[button] = code;
    }
    return map as Record<PadButton, string>;
  }, []);
  const [keyMap, setKeyMap] = useState<Record<PadButton, string>>(buildKeyMap);
  useEffect(() => {
    const handler = () => setKeyMap(buildKeyMap());
    window.addEventListener('ewb:settings-changed', handler);
    return () => window.removeEventListener('ewb:settings-changed', handler);
  }, [buildKeyMap]);

  // Input config — ports + gamepad tuning, reactive via the same settings event.
  const [gamepadCfg, setGamepadCfg] = useState(() => loadSettings().gamepad);
  const [controller, setController] = useState<ControllerSettings>(() => loadSettings().controller);
  useEffect(() => {
    const handler = () => {
      const s = loadSettings();
      setGamepadCfg(s.gamepad);
      setController(s.controller);
    };
    window.addEventListener('ewb:settings-changed', handler);
    return () => window.removeEventListener('ewb:settings-changed', handler);
  }, []);

  const activePortCount = controller.ports.filter(
    (p) => p.enabled && (p.keyboard || p.gamepad !== 'off'),
  ).length;
  const activePortMask = controller.ports.map((p) => p.enabled && (p.keyboard || p.gamepad !== 'off'));
  // Hint the engine which ports have players (demo core draws one ship per port).
  useEffect(() => {
    engineRef.current?.setActivePorts?.(activePortMask);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [controller]);

  const wasmPortWarnedRef = useRef(false);
  const pressButton = useCallback((port: number, button: PadButton, isPressed: boolean) => {
    const engine = engineRef.current;
    if (port === 0) {
      // The on-screen touch overlay visualizes Player 1 only.
      setPressed((prev) => {
        const next = new Set(prev);
        if (isPressed) next.add(button); else next.delete(button);
        return next;
      });
    }
    if (!engine) return;
    if (engine.kind === 'wasm') {
      // The upstream web core reads real KeyboardEvents on the canvas, and only models pad 1.
      if (port !== 0) {
        if (isPressed && !wasmPortWarnedRef.current) {
          wasmPortWarnedRef.current = true;
          appendLog('Ports P2+ need the demo core (or future upstream multi-pad exports) — the wasm core is single-pad.', 'warn');
        }
        return;
      }
      const code = keyMap[button];
      const canvas = canvasRef.current;
      if (canvas && code) {
        canvas.dispatchEvent(new KeyboardEvent(isPressed ? 'keydown' : 'keyup', { code, bubbles: true }));
      }
    } else {
      engine.setButton(port, button, isPressed);
    }
  }, [keyMap, appendLog]);

  // Physical keyboard → every port whose checklist includes the keyboard.
  useEffect(() => {
    const reverse = new Map<string, PadButton>();
    for (const [button, code] of Object.entries(keyMap)) reverse.set(code, button as PadButton);
    const isEditable = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const portsWithKeyboard = controller.ports
      .map((p, i) => (p.enabled && p.keyboard ? i : -1))
      .filter((i) => i >= 0);
    if (portsWithKeyboard.length === 0) return;
    const down = (event: KeyboardEvent) => {
      if (isEditable(event.target)) return;
      const button = reverse.get(event.code);
      if (button) {
        event.preventDefault();
        for (const p of portsWithKeyboard) pressButton(p, button, true);
      }
    };
    const up = (event: KeyboardEvent) => {
      const button = reverse.get(event.code);
      if (button) {
        event.preventDefault();
        for (const p of portsWithKeyboard) pressButton(p, button, false);
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [keyMap, pressButton, controller]);

  // Gamepads (wired & wireless) — standard mapping, one pad assignment per port,
  // polled once per frame and fed through the same pressButton() path as
  // keyboard/touch. Assignment is resolved per port: specific id wins (P1 first),
  // 'auto' ports share the remaining connected pads.
  const [portPads, setPortPads] = useState<(string | null)[]>([null, null, null, null]);
  const portHeldRef = useRef<ReadonlySet<PadButton>[]>([
    new Set(), new Set(), new Set(), new Set(),
  ]);
  const nonStandardLoggedRef = useRef(new Set<string>());
  useEffect(() => {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
      setPortPads([null, null, null, null]);
      return;
    }
    const tune = { map: gamepadCfg.map, deadzone: gamepadCfg.deadzone, stickAsDpad: gamepadCfg.leftStickAsDpad };
    let frame = 0;
    const poll = () => {
      frame = window.requestAnimationFrame(poll);
      let pads: (Gamepad | null)[] = [];
      try {
        pads = Array.from(navigator.getGamepads());
      } catch {
        pads = [];
      }
      const resolved = assignPadsToPorts(pads, controller.ports);
      // Publish device names per port (only when changed → no render storm).
      const names = resolved.map((pad) => (pad ? describeGamepad(pad.id) : null));
      setPortPads((prev) =>
        prev.length === names.length && prev.every((n, i) => n === names[i]) ? prev : names,
      );
      for (let p = 0; p < PORT_COUNT; p++) {
        const pad = resolved[p];
        if (pad && pad.mapping && pad.mapping !== 'standard' && !nonStandardLoggedRef.current.has(pad.id)) {
          nonStandardLoggedRef.current.add(pad.id);
          appendLog(`Gamepad "${describeGamepad(pad.id)}" reports mapping "${pad.mapping}" — only standard-layout pads are supported; button mapping will be approximate.`, 'warn');
        }
        const held = pad ? computePressedButtons(pad, tune) : EMPTY_PAD_SET;
        for (const { button, pressed: isPressed } of diffButtonSets(portHeldRef.current[p], held)) {
          pressButton(p, button, isPressed);
        }
        portHeldRef.current[p] = held;
      }
    };
    frame = window.requestAnimationFrame(poll);
    return () => {
      window.cancelAnimationFrame(frame);
      // Release anything still held so the core never sees a stuck key.
      for (let p = 0; p < PORT_COUNT; p++) {
        const leftover = portHeldRef.current[p];
        portHeldRef.current[p] = new Set();
        for (const button of leftover) {
          try { pressButton(p, button, false); } catch { /* engine may already be disposed */ }
        }
      }
    };
  }, [pressButton, appendLog, gamepadCfg, controller]);

  const onPauseResume = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (status === 'paused') engine.resume(); else engine.pause();
  }, [status]);

  const onReset = useCallback(() => {
    void engineRef.current?.reset();
    setCurrentGame(null);
  }, []);

  const onScreenshot = useCallback(() => {
    const shot = engineRef.current?.screenshot();
    if (!shot) { notify('Nothing to capture yet.', 'warn'); return; }
    const a = document.createElement('a');
    a.href = shot;
    a.download = `emulator-web-base-${Date.now()}.png`;
    a.click();
    notify('Screenshot saved.', 'success');
  }, [notify]);

  const onFullscreen = useCallback(() => {
    const shell = shellRef.current;
    if (!shell) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void shell.requestFullscreen().catch(() => notify('Fullscreen was blocked by the browser.', 'warn'));
  }, [notify]);

  const onCopyLog = useCallback(() => {
    void navigator.clipboard.writeText(log.join('\n')).then(
      () => notify('Log copied to clipboard.', 'success'),
      () => notify('Clipboard unavailable.', 'warn'),
    );
  }, [log, notify]);

  const slotFor = (n: number) => slots.find((s) => s.slot === n);

  return (
    <div className="view player-view" aria-label="Player">
      <div className="view-head">
        <div>
          <h1 className="view-title">Player</h1>
          <p className="view-desc">
            {currentGame
              ? <>Now running: <code>{currentGame.title}</code>{currentGame.serial ? <> · <code>{currentGame.serial}</code></> : null}</>
              : 'Boot a game from the Library, or press START in the attract screen of the demo core.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span className={`chip ${status === 'running' ? 'green' : status === 'error' ? 'red' : 'gold'}`}>{status.toUpperCase()}</span>
          {activePortCount > 0 && (
            <span
              className="chip plain"
              title={controller.ports
                .map((p, i) => (p.enabled ? `P${i + 1}: ${[p.keyboard ? 'keyboard' : null, p.gamepad !== 'off' ? (p.gamepad === 'auto' ? `pad auto${portPads[i] ? ` (${portPads[i]})` : ''}` : portPads[i] ?? 'pad (offline)') : null].filter(Boolean).join(' + ')}` : null))
                .filter(Boolean)
                .join(' · ')}
            >
              <IconGamepad size={11} /> {activePortCount}P CONTROLLER{activePortCount > 1 ? 'S' : ''}
            </span>
          )}
          {loadSettings().showFps && <span className="chip plain">{fps} FPS · FRAME {frame}</span>}
        </div>
      </div>

      <div className="player-layout">
        <section>
          <div className="screen-shell" ref={shellRef}>
            <canvas id="outputCanvas" ref={canvasRef} width={640} height={448} aria-label="Emulator output" />
            {status === 'idle' && (
              <div className="screen-overlay">
                <h3>No game booted</h3>
                <div className="quick-boot">
                  {quickBoot.length === 0 && <span className="muted">Import a disc image in the Library first.</span>}
                  {quickBoot.map((game) => (
                    <button key={game.id} onClick={() => void bootGame(game.id)}>
                      <span>{game.title}</span>
                      <small>{game.serial ?? game.kind.toUpperCase()}</small>
                    </button>
                  ))}
                  <button onClick={() => { pressButton(0, 'START', true); window.setTimeout(() => pressButton(0, 'START', false), 120); }}>
                    <span>Built-in demo — no game needed</span>
                    <small>START</small>
                  </button>
                </div>
              </div>
            )}
            {status === 'loading' && (
              <div className="screen-overlay"><h3>Loading…</h3></div>
            )}
          </div>

          <div className="player-controls">
            <button className="btn" onClick={onPauseResume} disabled={status !== 'running' && status !== 'paused'}>
              {status === 'paused' ? <IconPlay size={16} /> : <IconPause size={16} />}
              {status === 'paused' ? 'Resume' : 'Pause'}
            </button>
            <button className="btn" onClick={onReset}><IconRefresh size={16} /> Reset</button>
            <button className="btn" onClick={onScreenshot}><IconCamera size={16} /> Screenshot</button>
            <button className="btn" onClick={onFullscreen}><IconFullscreen size={16} /> Fullscreen</button>
            <span className="spacer" />
            <button className="btn" onClick={() => setSlotsOpen((v) => !v)} aria-expanded={slotsOpen}>
              <IconSave size={16} /> Savestates
            </button>
            <button className="btn" onClick={() => setLogOpen((v) => !v)} aria-expanded={logOpen}>
              <IconTerminal size={16} /> Console
            </button>
          </div>
          <div className="screen-frame-info">
            <span>640×448 · EE 294.912&nbsp;MHz · IOP 36.864&nbsp;MHz · NTSC/PAL AUTO</span>
            <span>·</span>
            <span>RENDERER: {loadSettings().renderer.toUpperCase()}</span>
          </div>

          {slotsOpen && (
            <div className="panel" style={{ marginTop: 14 }}>
              <div className="panel-head">
                <span className="panel-title"><IconSave size={13} /> Save states — {currentGame?.title ?? 'no game'}</span>
                <button className="btn btn-ghost btn-sm" onClick={() => setSlotsOpen(false)}>Close</button>
              </div>
              <div className="slots">
                {Array.from({ length: SLOT_COUNT }, (_, i) => i + 1).map((slot) => {
                  const data = slotFor(slot);
                  return (
                    <div key={slot} className={`slot${data ? ' has' : ''}`}>
                      {data?.screenshot
                        ? <img className="slot-thumb" src={data.screenshot} alt={`Slot ${slot} thumbnail`} />
                        : <div className="slot-empty">{slot}</div>}
                      <div>
                        {data ? (
                          <>
                            <div>SLOT {slot}</div>
                            <div style={{ opacity: 0.75 }}>{new Date(data.createdAt).toLocaleString()}</div>
                          </>
                        ) : (
                          <div>SLOT {slot} · EMPTY</div>
                        )}
                      </div>
                      <div className="slot-actions">
                        <button className="btn btn-sm btn-icon" title={`Save to slot ${slot}`} onClick={() => void onSaveSlot(slot)}><IconSave size={13} /></button>
                        <button className="btn btn-sm btn-icon" title={`Load slot ${slot}`} onClick={() => void onLoadSlot(slot)} disabled={!data}><IconLoad size={13} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <aside className="side-panel">
          <div className="panel">
            <div className="panel-head"><span className="panel-title">Controller map</span></div>
            <div className="pad-grid">
              {PAD_BUTTONS.map((button) => (
                <button
                  key={button}
                  className={`pad-btn${pressed.has(button) ? ' pressed' : ''}`}
                  onPointerDown={(e) => { e.preventDefault(); pressButton(0, button, true); }}
                  onPointerUp={() => pressButton(0, button, false)}
                  onPointerLeave={() => pressed.has(button) && pressButton(0, button, false)}
                  onPointerCancel={() => pressButton(0, button, false)}
                  onContextMenu={(e) => e.preventDefault()}
                  aria-label={button}
                >
                  <span className="glyph">{PAD_GLYPHS[button]}</span>
                  <span className="code">{formatKey(keyMap[button] ?? '')}</span>
                </button>
              ))}
            </div>
            <p className="muted" style={{ fontSize: 9.5, margin: '10px 2px 0', fontFamily: 'var(--mono)' }}>
              TOUCH-ENABLED · REMAP IN SETTINGS → CONTROLLER
            </p>
          </div>

          {logOpen && (
            <div className="panel">
              <div className="panel-head">
                <span className="panel-title"><IconTerminal size={13} /> Console</span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn btn-ghost btn-sm btn-icon" title="Copy log" onClick={onCopyLog}><IconCopy size={13} /></button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setLog([])}><IconTrash size={13} /></button>
                </div>
              </div>
              <div className="log-box" ref={logRef} role="log" aria-live="polite">
                {log.length === 0
                  ? <div className="log-empty">// engine output will appear here…</div>
                  : log.map((line, i) => {
                      const cls = line.includes('[ERROR]') ? 'log-line-error' : line.includes('[WARN') ? 'log-line-warn' : 'log-line-info';
                      return <div key={i} className={cls}>{line}</div>;
                    })}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
