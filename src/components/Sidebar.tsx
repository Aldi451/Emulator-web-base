import { IconChip, IconGamepad, IconLibrary, IconSearch, IconSettings } from './icons';

export type View = 'library' | 'player' | 'inspector' | 'settings';

interface SidebarProps {
  view: View;
  onNavigate: (view: View) => void;
  engineReady: boolean;
  engineName: string;
}

const ITEMS: { id: View; label: string; Icon: typeof IconLibrary }[] = [
  { id: 'library', label: 'Library', Icon: IconLibrary },
  { id: 'player', label: 'Player', Icon: IconGamepad },
  { id: 'inspector', label: 'Inspector', Icon: IconSearch },
  { id: 'settings', label: 'Settings', Icon: IconSettings },
];

export function Sidebar({ view, onNavigate, engineReady, engineName }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <svg className="brand-mark" viewBox="0 0 64 64" aria-hidden="true">
          <rect width="64" height="64" rx="14" fill="#0d1430" />
          <path fill="#57c8ff" d="M12 40c6-9 12-13.5 20-13.5S44 31 52 40c-2.4 1.3-5.4 2-9 2-4.2 0-7.9-.8-11.4-2.6-3.5 1.8-7.2 2.6-11.4 2.6-3.6 0-6.6-.7-9-2z" opacity="0.9" />
          <path fill="none" stroke="#7fd7ff" strokeWidth="2.6" strokeLinecap="round" d="M32 14v8" />
          <path fill="#7fd7ff" d="M29 15h6l-3-7z" />
        </svg>
        <div>
          <div className="brand-name">EMULATOR<em>WEB&nbsp;BASE</em></div>
          <div className="brand-sub">PLAY! · REIMAGINED</div>
        </div>
      </div>

      <nav className="nav" aria-label="Main navigation">
        <div className="nav-label">CONSOLE</div>
        {ITEMS.map(({ id, label, Icon }) => (
          <button
            key={id}
            className={`nav-item${view === id ? ' active' : ''}`}
            onClick={() => onNavigate(id)}
            aria-current={view === id ? 'page' : undefined}
          >
            <Icon size={19} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="sidebar-foot">
        <div className={`engine-badge${engineReady ? ' ready' : ''}`} title="Active emulation engine">
          <span className="engine-dot" />
          <div>
            <b>{engineReady ? 'ENGINE ONLINE' : 'ENGINE PENDING'}</b>
            <span>{engineName}</span>
          </div>
        </div>
        <div className="fps-chip"><IconChip size={10} style={{ verticalAlign: '-1px' }} /> v1.0.0 · MIT</div>
      </div>
    </aside>
  );
}
