import { useCallback, useEffect, useState } from 'react';
import { Sidebar, type View } from './components/Sidebar';
import { Library } from './components/Library';
import { Player, type BootRequest } from './components/Player';
import { Inspector } from './components/Inspector';
import { Settings } from './components/Settings';
import './styles.css';

interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'success' | 'warn' | 'error';
}

let toastId = 0;

export default function App() {
  const [view, setView] = useState<View>('library');
  const [engineInfo, setEngineInfo] = useState<{ ready: boolean; name: string }>({ ready: false, name: 'starting…' });
  const [bootRequest, setBootRequest] = useState<BootRequest | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const notify = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastId;
    setToasts((prev) => [...prev.slice(-2), { id, text, kind }]);
  }, []);

  useEffect(() => {
    if (toasts.length === 0) return;
    const timer = window.setTimeout(() => setToasts((prev) => prev.slice(1)), 4200);
    return () => window.clearTimeout(timer);
  }, [toasts]);

  const onBoot = useCallback((gameId: string) => {
    setBootRequest({ gameId, nonce: Date.now() });
    setView('player');
  }, []);

  const onEngineInfo = useCallback((kind: 'demo' | 'wasm' | null, name: string) => {
    setEngineInfo({ ready: kind !== null, name });
  }, []);

  return (
    <div className="app">
      <Sidebar view={view} onNavigate={setView} engineReady={engineInfo.ready} engineName={engineInfo.name} />
      <main className="main">
        {/* Player stays mounted so the console session survives tab switches. */}
        <div className={view === 'player' ? 'view-host' : 'hidden-view'} style={{ position: 'absolute', inset: 0 }}>
          <Player bootRequest={bootRequest} notify={notify} onEngineInfo={onEngineInfo} />
        </div>
        {view === 'library' && <Library onBoot={onBoot} notify={notify} />}
        {view === 'inspector' && <Inspector notify={notify} />}
        {view === 'settings' && <Settings notify={notify} />}
      </main>

      <div className="toasts" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast ${toast.kind}`} role="status">{toast.text}</div>
        ))}
      </div>
    </div>
  );
}
