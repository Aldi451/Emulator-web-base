import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearAllData, importGameFile, listGames, removeGame, type LibraryGame,
} from '../core/library';
import { formatBytes } from '../core/elf';
import {
  IconCheck, IconDisc, IconDownload, IconGamepad, IconLibrary, IconTrash, IconUpload,
} from './icons';

interface LibraryProps {
  onBoot: (gameId: string) => void;
  notify: (text: string, kind?: 'info' | 'success' | 'warn' | 'error') => void;
}

export function Library({ onBoot, notify }: LibraryProps) {
  const [games, setGames] = useState<LibraryGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(0);
  const [confirmClear, setConfirmClear] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      setGames(await listGames());
    } catch (err) {
      notify(`Could not read the library: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const importFiles = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    setImporting((n) => n + files.length);
    for (const file of files) {
      const result = await importGameFile(file);
      if (result.error) notify(result.error, 'error');
      else if (result.warning) notify(result.warning, 'warn');
      else notify(`Imported “${result.game?.title}”.`, 'success');
      setImporting((n) => n - 1);
    }
    await refresh();
  }, [notify, refresh]);

  const onDrop = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = Array.from(event.dataTransfer.files);
    void importFiles(files);
  }, [importFiles]);

  const onRemove = useCallback(async (game: LibraryGame) => {
    if (!window.confirm(`Remove “${game.title}” from the library? Saved states will be deleted too.`)) return;
    await removeGame(game.id);
    notify(`Removed “${game.title}”.`, 'info');
    await refresh();
  }, [notify, refresh]);

  const onClearAll = useCallback(async () => {
    await clearAllData();
    setConfirmClear(false);
    notify('Library and save states cleared.', 'info');
    await refresh();
  }, [notify, refresh]);

  return (
    <div className="view" aria-label="Game library">
      <div className="view-head">
        <div>
          <h1 className="view-title">Library</h1>
          <p className="view-desc">
            Drop your PlayStation 2 disc images (<code>.iso</code>) or homebrew executables (<code>.elf</code>).
            Metadata is parsed locally — <code>SYSTEM.CNF</code>, serial, region, VMODE — and stored with the game in your browser.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {games.length > 0 && !confirmClear && (
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(true)}>Clear all</button>
          )}
          {confirmClear && (
            <>
              <button className="btn btn-danger btn-sm" onClick={() => void onClearAll()}>Confirm clear</button>
              <button className="btn btn-ghost btn-sm" onClick={() => setConfirmClear(false)}>Keep</button>
            </>
          )}
          <button className="btn btn-primary" onClick={() => fileInput.current?.click()}>
            <IconUpload size={16} /> Import game
          </button>
        </div>
      </div>

      <div
        className={`dropzone${dragging ? ' dragover' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        role="button"
        tabIndex={0}
        onClick={() => fileInput.current?.click()}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileInput.current?.click(); }}
        aria-label="Drop disc images here"
      >
        <div className="dz-icon"><IconUpload size={30} /></div>
        <b>Drop games here</b> or click to browse
        <div className="dz-hint">.ISO · .IMG · .BIN — RAW 2048/2336/2352 SECTORS · .ELF HOMEBREW · CHD UNSUPPORTED (USE .ISO)</div>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".iso,.img,.bin,.cso,.elf,.out"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          void importFiles(files);
          e.target.value = '';
        }}
      />

      {importing > 0 && <p className="muted" role="status">Importing… {importing} remaining</p>}

      {loading ? (
        <p className="muted">Loading library…</p>
      ) : games.length === 0 ? (
        <div className="empty-state">
          <IconLibrary size={44} color="#57c8ff" />
          <h3>No games yet</h3>
          <p>
            Import a PlayStation 2 disc image to see it here. The disc is parsed locally in your browser —
            nothing is uploaded anywhere. For legal reasons, create disc dumps from media you own.
          </p>
          <button className="btn btn-primary" onClick={() => fileInput.current?.click()}>
            <IconUpload size={16} /> Import your first game
          </button>
        </div>
      ) : (
        <div className="library-grid">
          {games.map((game) => (
            <article className="game-card" key={game.id}>
              <button
                className="game-remove btn btn-icon btn-ghost"
                title="Remove from library"
                aria-label={`Remove ${game.title}`}
                onClick={() => void onRemove(game)}
              >
                <IconTrash size={15} />
              </button>
              {game.cover
                ? <img className="game-cover" src={game.cover} alt={`Cover art for ${game.title}`} loading="lazy" />
                : (
                  <div className="game-cover-fallback"><IconDisc size={56} /></div>
                )}
              <div className="game-body">
                <div className="game-title" title={game.title}>{game.title}</div>
                <div className="game-meta">
                  {game.serial && <span className="game-serial">{game.serial}</span>}
                  {game.region && <span className="chip plain">{game.region}</span>}
                  {game.vmode && <span className="chip gold">{game.vmode}</span>}
                  <span className="game-serial">{formatBytes(game.fileSize)}</span>
                </div>
                <div className="game-actions">
                  <button className="btn btn-primary btn-sm" onClick={() => onBoot(game.id)} aria-label={`Boot ${game.title}`}>
                    <IconGamepad size={14} /> Boot
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <p className="muted" style={{ marginTop: 26, fontSize: 10.5, fontFamily: 'var(--mono)' }}>
        <IconCheck size={11} style={{ verticalAlign: '-1px' }} /> Stored locally via IndexedDB — clearing site data removes
        your library. Play! compatibility is tracked upstream at github.com/jpd002/Play-Compatibility.
        {' '}<IconDownload size={11} style={{ verticalAlign: '-1px' }} /> No files ever leave this device.
      </p>
    </div>
  );
}
