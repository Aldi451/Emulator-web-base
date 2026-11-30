/**
 * library.ts — IndexedDB-backed game library + save states.
 *
 * Games (metadata + the original disc/ELF Blob) and save states (engine state
 * payload + screenshot thumbnail) persist entirely in the browser — no server,
 * no account. Blobs are stored by structured clone, so even multi-GB discs
 * work in modern browsers (quota permitting; a warning is surfaced otherwise).
 */

import { openDisc, type DiscImage } from './iso9660';

export interface LibraryGame {
  id: string;
  fileName: string;
  kind: 'iso' | 'elf';
  title: string;
  serial: string | null;
  region: string | null;
  vmode: string | null;
  bootElf: string | null;
  fileSize: number;
  addedAt: number;
  lastPlayedAt: number | null;
  cover: string; // data URL or '' when canvas unavailable
  file: Blob;
}

export interface SaveSlot {
  id: string;      // `${gameId}:${slot}`
  gameId: string;
  slot: number;
  createdAt: number;
  screenshot: string | null;
  state: string;   // engine-defined serialized state (JSON string)
}

const DB_NAME = 'emulator-web-base';
const DB_VERSION = 1;
const GAMES = 'games';
const SAVES = 'saves';

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(GAMES)) db.createObjectStore(GAMES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(SAVES)) {
        const store = db.createObjectStore(SAVES, { keyPath: 'id' });
        store.createIndex('gameId', 'gameId', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function withStore<T>(name: string | string[], mode: IDBTransactionMode, fn: (store: IDBObjectStore) => Promise<T> | T): Promise<T> {
  const db = await openDb();
  try {
    const tx = db.transaction(name, mode);
    const first = Array.isArray(name) ? name[0] : name;
    const result = await fn(tx.objectStore(first));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
    return result;
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------- cover art

function hashString(input: string): number {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Deterministic procedural cover so every library entry gets artwork. */
export function generateCover(title: string, serial: string | null): string {
  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const seed = hashString(title + (serial ?? ''));
  const hueA = seed % 360;
  const hueB = (hueA + 40 + (seed >>> 8) % 80) % 360;

  const gradient = ctx.createLinearGradient(0, 0, 0, 320);
  gradient.addColorStop(0, `hsl(${hueA} 62% 30%)`);
  gradient.addColorStop(0.55, `hsl(${hueB} 70% 14%)`);
  gradient.addColorStop(1, '#05070f');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 256, 320);

  // Diagonal specular band.
  ctx.save();
  ctx.translate(128, 160);
  ctx.rotate(-0.5);
  const band = ctx.createLinearGradient(-200, 0, 200, 0);
  band.addColorStop(0, 'rgba(255,255,255,0)');
  band.addColorStop(0.5, 'rgba(160,220,255,0.22)');
  band.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = band;
  ctx.fillRect(-260, -60, 520, 120);
  ctx.restore();

  // "PS2" style console wordmark line.
  ctx.fillStyle = 'rgba(210,235,255,0.85)';
  ctx.font = '700 15px ui-monospace, monospace';
  ctx.fillText('PLAYSTATION 2', 18, 28);

  // Title (wrapped, max 4 lines).
  ctx.fillStyle = '#eef6ff';
  ctx.font = '700 26px system-ui, sans-serif';
  const words = title.toUpperCase().split(/\s+/);
  let line = '';
  let y = 128;
  for (const word of words) {
    const candidate = line ? line + ' ' + word : word;
    if (ctx.measureText(candidate).width > 220 && line) {
      ctx.fillText(line, 18, y);
      y += 30;
      line = word;
      if (y > 240) break;
    } else line = candidate;
  }
  if (line && y <= 244) ctx.fillText(line, 18, y);

  // Serial footer.
  ctx.fillStyle = 'rgba(190,215,240,0.75)';
  ctx.font = '600 12px ui-monospace, monospace';
  ctx.fillText(serial ?? 'HOMEBREW / ELF', 18, 300);
  return canvas.toDataURL('image/png');
}

// ------------------------------------------------------------- public API

function cleanTitle(raw: string): string {
  const t = raw.replace(/_/g, ' ').trim();
  return t.length ? t : 'UNKNOWN DISC';
}

export async function listGames(): Promise<LibraryGame[]> {
  return withStore(GAMES, 'readonly', async (store) => {
    const all = await requestToPromise(store.getAll() as IDBRequest<LibraryGame[]>);
    return all.sort((a, b) => (b.lastPlayedAt ?? b.addedAt) - (a.lastPlayedAt ?? a.addedAt));
  });
}

export interface ImportResult {
  game?: LibraryGame;
  warning?: string;
  error?: string;
}

export async function importGameFile(file: File): Promise<ImportResult> {
  const name = file.name;
  const lower = name.toLowerCase();
  const isIsoLike = /\.(iso|img|bin|cso)$/i.test(lower) || lower.endsWith('.iso');
  const isElf = /\.(elf|out)$/i.test(lower);
  const isChd = lower.endsWith('.chd');

  if (isChd) {
    return { error: 'CHD disc images are not parsed in the browser yet (they need libchdr). Use an .iso dump instead.' };
  }

  const base: Omit<LibraryGame, 'file'> = {
    id: crypto.randomUUID(),
    fileName: name,
    kind: isElf ? 'elf' : 'iso',
    title: name.replace(/\.[^.]+$/, ''),
    serial: null,
    region: null,
    vmode: null,
    bootElf: null,
    fileSize: file.size,
    addedAt: Date.now(),
    lastPlayedAt: null,
    cover: '',
  };

  let warning: string | undefined;
  if (isIsoLike) {
    try {
      const disc: DiscImage = await openDisc(file);
      base.title = cleanTitle(disc.info.volumeId);
      base.serial = disc.info.serial;
      base.region = disc.info.region;
      base.bootElf = disc.info.bootElf;
      base.vmode = disc.info.systemCnf?.['VMODE'] ?? null;
    } catch (err) {
      warning = `Imported, but disc metadata could not be read: ${err instanceof Error ? err.message : String(err)}`;
    }
  }

  base.cover = generateCover(base.title, base.serial);

  const game: LibraryGame = { ...base, file };
  try {
    await withStore(GAMES, 'readwrite', (store) => { store.put(game); });
  } catch (err) {
    return { error: `Could not persist the game (browser storage quota?): ${err instanceof Error ? err.message : String(err)}` };
  }
  return { game, warning };
}

export async function removeGame(id: string): Promise<void> {
  await withStore([GAMES, SAVES], 'readwrite', async (store) => {
    store.delete(id);
    // Clean up save states that belong to this game.
    const saves = store.transaction.objectStore(SAVES);
    const index = saves.index('gameId');
    const keys = await requestToPromise(index.getAllKeys(id));
    for (const key of keys) saves.delete(key);
  });
}

export async function touchLastPlayed(id: string): Promise<void> {
  await withStore(GAMES, 'readwrite', async (store) => {
    const game = await requestToPromise(store.get(id) as IDBRequest<LibraryGame | undefined>);
    if (game) {
      game.lastPlayedAt = Date.now();
      store.put(game);
    }
  });
}

export async function getGame(id: string): Promise<LibraryGame | undefined> {
  return withStore(GAMES, 'readonly', (store) => requestToPromise(store.get(id) as IDBRequest<LibraryGame | undefined>));
}

// ------------------------------------------------------------ save states

export async function saveSlot(slot: SaveSlot): Promise<void> {
  await withStore(SAVES, 'readwrite', (store) => { store.put(slot); });
}

export async function listSaveSlots(gameId: string): Promise<SaveSlot[]> {
  return withStore(SAVES, 'readonly', async (store) => {
    const index = store.index('gameId');
    const all = await requestToPromise(index.getAll(gameId) as IDBRequest<SaveSlot[]>);
    return all.sort((a, b) => a.slot - b.slot);
  });
}

export async function deleteSaveSlot(id: string): Promise<void> {
  await withStore(SAVES, 'readwrite', (store) => { store.delete(id); });
}

/** Drop every persisted game and save state. */
export async function clearAllData(): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([GAMES, SAVES], 'readwrite');
      tx.objectStore(GAMES).clear();
      tx.objectStore(SAVES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
