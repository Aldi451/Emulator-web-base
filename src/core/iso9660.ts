/**
 * iso9660.ts — minimal, async ISO9660 (ECMA-119) reader for PlayStation 2 disc images.
 *
 * Written from the spec as part of the Emulator Web Base project (see docs/STUDY.md).
 * Supports 2048-byte logical sectors as well as raw 2352/2336-byte dumps (Mode 1/2 Form 1),
 * single-extent files, and recursive directory traversal with safety limits.
 *
 * Everything is read on demand straight from the Blob/File — the disc is never
 * materialised fully in memory (important for multi-gigabyte DVDs).
 */

export interface IsoFileEntry {
  /** Absolute path from volume root, e.g. "/SLUS_203.12;1". Directories end with "/". */
  path: string;
  /** Display name (version suffix kept, e.g. "SYSTEM.CNF;1" → "SYSTEM.CNF;1"). */
  name: string;
  extentLba: number;
  size: number;
  isDirectory: boolean;
}

export interface DiscInfo {
  sectorSize: number;
  volumeId: string;
  systemId: string;
  /** Total logical blocks declared in the Primary Volume Descriptor. */
  volumeBlocks: number;
  volumeBytes: number;
  /** Number of files and directories discovered while walking the tree. */
  fileCount: number;
  dirCount: number;
  /** Parsed SYSTEM.CNF, if present (keys upper-cased). */
  systemCnf: Record<string, string> | null;
  /** Normalised boot ELF path from SYSTEM.CNF BOOT2 (e.g. "/SLUS_203.12"), if any. */
  bootElf: string | null;
  /** Serial parsed from BOOT2, e.g. "SLUS-203.12", if recognisable. */
  serial: string | null;
  /** Region guess from the serial prefix, e.g. "NTSC-U". */
  region: string | null;
}

export interface DiscImage {
  info: DiscInfo;
  /** Flat list of every file and directory found (directories first per level). */
  entries: IsoFileEntry[];
  /** Case-insensitive lookup by absolute path (leading slash). */
  find(path: string): IsoFileEntry | undefined;
  /** Read raw bytes of a file entry. */
  readFile(entry: IsoFileEntry): Promise<Uint8Array>;
  /** Convenience: read a file as text (UTF-8-ish, Latin-1 preserved). */
  readText(path: string): Promise<string | null>;
  /** Sector size used for this image. */
  readonly sectorSize: number;
}

const PVD_SECTOR = 16;
const MAX_ENTRIES = 20000;
const MAX_DEPTH = 16;

interface SectorLayout { sectorSize: number; dataOffset: number }

async function probeLayout(blob: Blob): Promise<SectorLayout> {
  const candidates: SectorLayout[] = [
    { sectorSize: 2048, dataOffset: 0 },
    { sectorSize: 2352, dataOffset: 0x10 }, // Mode 1 raw
    { sectorSize: 2352, dataOffset: 0x18 }, // Mode 2 Form 1 raw
    { sectorSize: 2336, dataOffset: 0 },    // Raw without sync/header
  ];
  for (const c of candidates) {
    const start = PVD_SECTOR * c.sectorSize + c.dataOffset;
    const header = new Uint8Array(await blob.slice(start, start + 8).arrayBuffer());
    if (header[0] === 1 && String.fromCharCode(...header.slice(1, 6)) === 'CD001' && header[6] === 1) {
      return c;
    }
  }
  throw new Error('Not a valid ISO9660 image (Primary Volume Descriptor not found at sector 16).');
}

function u32le(b: DataView, o: number) { return b.getUint32(o, true); }

interface RawDirectoryRecord {
  extentLba: number;
  dataLength: number;
  flags: number;
  fileId: Uint8Array;
  recordLength: number;
}

function parseDirectoryRecord(buf: DataView, offset: number): RawDirectoryRecord | null {
  const recordLength = buf.getUint8(offset);
  if (recordLength === 0) return null;
  if (offset + recordLength > buf.byteLength) return null;
  const extentLba = u32le(buf, offset + 2);
  const dataLength = u32le(buf, offset + 10);
  const flags = buf.getUint8(offset + 25);
  const nameLength = buf.getUint8(offset + 32);
  const fileId = new Uint8Array(nameLength);
  for (let i = 0; i < nameLength; i++) fileId[i] = buf.getUint8(offset + 33 + i);
  return { extentLba, dataLength, flags, fileId, recordLength };
}

function decodeName(fileId: Uint8Array): string {
  // ISO9660 names are ASCII (a-char/d-char). Fall back to Latin-1 for safety.
  let out = '';
  for (const byte of fileId) out += String.fromCharCode(byte);
  return out;
}

function sanitizeCnf(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim().toUpperCase();
    const value = line.slice(eq + 1).trim();
    if (key) result[key] = value;
  }
  return result;
}

/** Normalise "cdrom0:\SLUS_203.12;1" → "/SLUS_203.12" (version dropped). */
export function normalizeBoot2(boot2: string | undefined): string | null {
  if (!boot2) return null;
  let p = boot2.trim().replace(/^[a-zA-Z0-9_]+:[\\/]*/, ''); // strip "cdrom0:\" / "cdrom:" prefixes
  p = p.replace(/;[0-9]+$/, '');                             // strip ";1" version suffix
  p = p.replace(/\\/g, '/');
  if (!p.startsWith('/')) p = '/' + p;
  return p;
}

/** Extract "SLUS-203.12" style serial from a BOOT2 path. */
export function extractSerial(bootElf: string | null): string | null {
  if (!bootElf) return null;
  const m = /([A-Za-z]{4})[-_](\d{3})\.(\d{2})/.exec(bootElf);
  if (!m) return null;
  return `${m[1].toUpperCase()}-${m[2]}.${m[3]}`;
}

const SERIAL_REGIONS: Record<string, string> = {
  SLUS: 'NTSC-U', SCUS: 'NTSC-U', SCED: 'NTSC-U',
  SLES: 'PAL', SCES: 'PAL', SCED_EU: 'PAL',
  SLPS: 'NTSC-J', SCPS: 'NTSC-J', SLPM: 'NTSC-J',
  SLKA: 'NTSC-K', SCKA: 'NTSC-K',
};

export function regionForSerial(serial: string | null): string | null {
  if (!serial) return null;
  return SERIAL_REGIONS[serial.slice(0, 4).toUpperCase()] ?? 'Unknown';
}

export async function openDisc(blob: Blob): Promise<DiscImage> {
  const layout = await probeLayout(blob);
  const { sectorSize, dataOffset } = layout;

  const readSector = async (lba: number): Promise<Uint8Array> => {
    const start = lba * sectorSize + dataOffset;
    if (start + sectorSize > blob.size) throw new Error(`LBA ${lba} out of range`);
    return new Uint8Array(await blob.slice(start, start + sectorSize).arrayBuffer());
  };

  // ---- Primary Volume Descriptor -------------------------------------------
  const pvdBytes = await readSector(PVD_SECTOR);
  const pvd = new DataView(pvdBytes.buffer, pvdBytes.byteOffset, pvdBytes.byteLength);
  const systemId = decodeName(new Uint8Array(pvdBytes.buffer, pvdBytes.byteOffset + 8, 32)).trim();
  const volumeId = decodeName(new Uint8Array(pvdBytes.buffer, pvdBytes.byteOffset + 40, 32)).trim();
  const volumeBlocks = u32le(pvd, 80);
  const rootExtent = u32le(pvd, 156 + 2);
  const rootDataLength = u32le(pvd, 156 + 10);

  // ---- Walk directory tree ---------------------------------------------------
  const entries: IsoFileEntry[] = [];
  let fileCount = 0;
  let dirCount = 0;

  const walk = async (extentLba: number, dataLength: number, prefix: string, depth: number): Promise<void> => {
    if (depth > MAX_DEPTH || entries.length >= MAX_ENTRIES) return;
    const dirBytes = new Uint8Array(await blob.slice(
      extentLba * sectorSize + dataOffset,
      extentLba * sectorSize + dataOffset + dataLength,
    ).arrayBuffer());
    const view = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
    let offset = 0;
    while (offset < view.byteLength) {
      const record = parseDirectoryRecord(view, offset);
      if (!record) {
        // Padding to the next sector boundary.
        offset = (Math.floor(offset / sectorSize) + 1) * sectorSize;
        continue;
      }
      offset += record.recordLength;
      if (entries.length >= MAX_ENTRIES) return;
      if (record.fileId.length === 1 && (record.fileId[0] === 0 || record.fileId[0] === 1)) continue; // "." / ".."
      const isDirectory = (record.flags & 0x02) !== 0;
      const name = decodeName(record.fileId);
      const path = (prefix === '/' ? '/' : prefix + '/') + name.replace(/;[0-9]+$/, '');
      entries.push({ path, name, extentLba: record.extentLba, size: record.dataLength, isDirectory });
      if (isDirectory) {
        dirCount++;
        await walk(record.extentLba, record.dataLength, path, depth + 1);
      } else {
        fileCount++;
      }
    }
  };

  await walk(rootExtent, rootDataLength, '/', 0);

  const byPath = new Map<string, IsoFileEntry>();
  for (const e of entries) byPath.set(e.path.toUpperCase(), e);
  const find = (path: string) => {
    let p = path.replace(/\\/g, '/');
    if (!p.startsWith('/')) p = '/' + p;
    p = p.replace(/;[0-9]+$/, '');
    return byPath.get(p.toUpperCase());
  };

  const readFile = async (entry: IsoFileEntry): Promise<Uint8Array> => {
    if (entry.isDirectory) throw new Error('Cannot read a directory entry.');
    const start = entry.extentLba * sectorSize + dataOffset;
    return new Uint8Array(await blob.slice(start, start + entry.size).arrayBuffer());
  };

  const readText = async (path: string): Promise<string | null> => {
    const e = find(path);
    if (!e || e.isDirectory) return null;
    const bytes = await readFile(e);
    return new TextDecoder('latin1').decode(bytes);
  };

  // ---- SYSTEM.CNF ------------------------------------------------------------
  const cnfText = await readText('/SYSTEM.CNF');
  const systemCnf = cnfText ? sanitizeCnf(cnfText) : null;
  const bootElf = normalizeBoot2(systemCnf?.['BOOT2'] ?? systemCnf?.['BOOT']);
  const serial = extractSerial(bootElf);
  const region = regionForSerial(serial);

  const info: DiscInfo = {
    sectorSize,
    volumeId: volumeId || '(untitled volume)',
    systemId,
    volumeBlocks,
    volumeBytes: volumeBlocks * sectorSize,
    fileCount,
    dirCount,
    systemCnf,
    bootElf,
    serial,
    region,
  };

  return {
    info,
    entries,
    find,
    readFile,
    readText,
    sectorSize,
  };
}
