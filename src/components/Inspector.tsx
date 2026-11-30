import { useCallback, useMemo, useRef, useState } from 'react';
import {
  openDisc, type DiscImage, type IsoFileEntry,
} from '../core/iso9660';
import {
  parseElf, formatHex, formatBytes, describeElfFlags, type ElfFile,
} from '../core/elf';
import { disassemble, type DisasmLine } from '../core/r5900';
import {
  IconChevron, IconDownload, IconFile, IconFolder, IconSearch, IconUpload,
} from './icons';

interface InspectorProps {
  notify: (text: string, kind?: 'info' | 'success' | 'warn' | 'error') => void;
}

type Tab = 'overview' | 'files' | 'cnf' | 'ehdr' | 'phdr' | 'sections' | 'symbols' | 'disasm';

interface ElfSource {
  name: string;
  bytes: Uint8Array;
  elf: ElfFile;
}

function downloadBytes(name: string, data: Uint8Array, mime = 'application/octet-stream') {
  const blob = new Blob([data.slice().buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export function Inspector({ notify }: InspectorProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [parsing, setParsing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [disc, setDisc] = useState<DiscImage | null>(null);
  const [discName, setDiscName] = useState('');
  const [elfSource, setElfSource] = useState<ElfSource | null>(null);
  const [tab, setTab] = useState<Tab>('overview');
  const [query, setQuery] = useState('');
  const [symbolQuery, setSymbolQuery] = useState('');
  const [disasmCount, setDisasmCount] = useState<32 | 64 | 128>(64);

  const reset = useCallback(() => {
    setDisc(null); setElfSource(null); setError(null); setDiscName(''); setQuery(''); setSymbolQuery('');
  }, []);

  const analyze = useCallback(async (file: File) => {
    setParsing(true);
    reset();
    setDiscName(file.name);
    try {
      // ELF magic sniff first — a raw boot ELF can be analyzed directly.
      const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
      const looksElf = head.length === 4 && head[0] === 0x7f && head[1] === 0x45 && head[2] === 0x4c && head[3] === 0x46;
      if (looksElf || /\.(elf|out)$/i.test(file.name)) {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const elf = parseElf(bytes);
        setElfSource({ name: file.name, bytes, elf });
        setTab('ehdr');
        notify('ELF parsed.', 'success');
      } else {
        const image = await openDisc(file);
        setDisc(image);
        setTab('overview');
        notify(`Disc parsed — ${image.info.fileCount} files found.`, 'success');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      notify('Could not analyze that file.', 'error');
    } finally {
      setParsing(false);
    }
  }, [notify, reset]);

  const analyzeBootElf = useCallback(async () => {
    if (!disc?.info.bootElf) { notify('No BOOT2 path in SYSTEM.CNF.', 'warn'); return; }
    const entry = disc.find(disc.info.bootElf);
    if (!entry || entry.isDirectory) { notify(`BOOT2 “${disc.info.bootElf}” not found in image.`, 'error'); return; }
    setParsing(true);
    try {
      const bytes = await disc.readFile(entry);
      const elf = parseElf(bytes);
      setElfSource({ name: entry.path, bytes, elf });
      setTab('ehdr');
      notify('Boot ELF extracted and parsed.', 'success');
    } catch (err) {
      notify(`ELF extraction failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setParsing(false);
    }
  }, [disc, notify]);

  const filteredEntries = useMemo(() => {
    if (!disc) return [];
    const q = query.trim().toUpperCase();
    if (!q) return disc.entries.slice(0, 800);
    return disc.entries.filter((e) => e.path.toUpperCase().includes(q)).slice(0, 800);
  }, [disc, query]);

  const filteredSymbols = useMemo(() => {
    if (!elfSource) return [];
    const q = symbolQuery.trim().toUpperCase();
    const syms = elfSource.elf.symbols;
    if (!q) return syms.slice(0, 400);
    return syms.filter((s) => s.name.toUpperCase().includes(q)).slice(0, 400);
  }, [elfSource, symbolQuery]);

  const disasm = useMemo<DisasmLine[]>(() => {
    if (!elfSource) return [];
    const { bytes, elf } = elfSource;
    const entry = elf.header.entry;
    const load = elf.programHeaders.find((ph) => ph.type === 1 && entry >= ph.vaddr && entry < ph.vaddr + ph.filesz);
    const fileOffset = load ? load.offset + (entry - load.vaddr) : 0;
    return disassemble(bytes, entry, fileOffset, disasmCount);
  }, [elfSource, disasmCount]);

  const downloadEntry = useCallback(async (entry: IsoFileEntry) => {
    if (!disc) return;
    try {
      const data = await disc.readFile(entry);
      downloadBytes(entry.name.replace(/;.*$/, ''), data);
      notify(`Downloaded ${entry.name}.`, 'success');
    } catch (err) {
      notify(`Download failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }, [disc, notify]);

  const downloadBootElf = useCallback(async () => {
    if (!disc?.info.bootElf) return;
    const entry = disc.find(disc.info.bootElf);
    if (!entry) return;
    const data = await disc.readFile(entry);
    downloadBytes(entry.name.replace(/;.*$/, '') || 'boot.elf', data);
  }, [disc]);

  const downloadCnf = useCallback(async () => {
    if (!disc) return;
    const text = await disc.readText('/SYSTEM.CNF');
    if (text) downloadBytes('SYSTEM.CNF', new TextEncoder().encode(text), 'text/plain');
  }, [disc]);

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'overview', label: 'Overview', show: !!disc },
    { id: 'files', label: `Files${disc ? ` (${disc.info.fileCount})` : ''}`, show: !!disc },
    { id: 'cnf', label: 'SYSTEM.CNF', show: !!disc },
    { id: 'ehdr', label: 'ELF Header', show: !!elfSource },
    { id: 'phdr', label: 'Program Headers', show: !!elfSource },
    { id: 'sections', label: 'Sections', show: !!elfSource },
    { id: 'symbols', label: `Symbols (${elfSource?.elf.symbols.length ?? 0})`, show: !!elfSource },
    { id: 'disasm', label: 'Disassembly (EE)', show: !!elfSource },
  ];

  return (
    <div className="view" aria-label="Disc and ELF inspector">
      <div className="view-head">
        <div>
          <h1 className="view-title">Inspector</h1>
          <p className="view-desc">
            Point it at a <code>.iso</code> disc image or a PS2 <code>.elf</code> executable.
            It parses ISO9660 (multi-sector dumps OK), <code>SYSTEM.CNF</code>, ELF structures and disassembles
            the Emotion Engine entry point — the tools a web emulator frontend usually never ships.
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => fileInput.current?.click()} disabled={parsing}>
          <IconUpload size={16} /> {parsing ? 'Parsing…' : 'Open file'}
        </button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".iso,.img,.bin,.elf,.out"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void analyze(file);
          e.target.value = '';
        }}
      />

      {error && (
        <div className="panel" role="alert" style={{ borderColor: 'rgba(255,125,156,0.4)', marginBottom: 16 }}>
          <b style={{ color: 'var(--err)' }}>Parse failed.</b> <span className="muted">{error}</span>
        </div>
      )}

      {!disc && !elfSource && !error && (
        <div
          className="dropzone"
          style={{ maxWidth: 560, margin: '40px auto' }}
          role="button"
          tabIndex={0}
          onClick={() => fileInput.current?.click()}
          onKeyDown={(e) => e.key === 'Enter' && fileInput.current?.click()}
        >
          <div className="dz-icon"><IconSearch size={30} /></div>
          <b>Drop or open a file to analyze</b>
          <div className="dz-hint">ISO9660 PVD · SYSTEM.CNF · ELF32 PROGRAM/SECTION/SYMBOL TABLES · R5900 DISASSEMBLER</div>
        </div>
      )}

      {(disc || elfSource) && (
        <>
          {disc && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
              <span className="chip gold">DISC</span>
              <span className="mono" style={{ fontSize: 12 }}>{discName}</span>
              {disc.info.bootElf && (
                <button className="btn btn-sm" onClick={() => void analyzeBootElf()}>
                  <IconChevron size={13} /> Extract &amp; analyze boot ELF
                </button>
              )}
            </div>
          )}
          {elfSource && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 4 }}>
              <span className="chip green">ELF</span>
              <span className="mono" style={{ fontSize: 12 }}>{elfSource.name}</span>
              {elfSource.elf.isProbablyPs2 && <span className="chip">EM_MIPS · PS2</span>}
            </div>
          )}

          <div className="inspector-tabs" role="tablist">
            {tabs.filter((t) => t.show).map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={tab === t.id}
                className={`inspector-tab${tab === t.id ? ' active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'overview' && disc && (
            <div className="info-grid">
              <div className="info-cell"><div className="k">Volume ID</div><div className="v mono">{disc.info.volumeId}</div></div>
              <div className="info-cell"><div className="k">System ID</div><div className="v mono">{disc.info.systemId || '—'}</div></div>
              <div className="info-cell"><div className="k">Sector size</div><div className="v">{disc.info.sectorSize} bytes {disc.info.sectorSize !== 2048 && '(raw dump)'}</div></div>
              <div className="info-cell"><div className="k">Volume size</div><div className="v">{formatBytes(disc.info.volumeBytes)} · {disc.info.volumeBlocks.toLocaleString()} blocks</div></div>
              <div className="info-cell"><div className="k">Files / Dirs</div><div className="v">{disc.info.fileCount} files · {disc.info.dirCount} dirs</div></div>
              <div className="info-cell"><div className="k">Boot ELF (BOOT2)</div><div className="v mono">{disc.info.bootElf ?? '—'}</div></div>
              <div className="info-cell"><div className="k">Serial</div><div className="v mono">{disc.info.serial ?? '—'}</div></div>
              <div className="info-cell"><div className="k">Region</div><div className="v">{disc.info.region ?? '—'}</div></div>
              <div className="info-cell"><div className="k">Video mode</div><div className="v">{disc.info.systemCnf?.['VMODE'] ?? '—'}</div></div>
              <div className="info-cell"><div className="k">Disc version</div><div className="v mono">{disc.info.systemCnf?.['VER'] ?? '—'}</div></div>
              <div className="info-cell">
                <div className="k">Actions</div>
                <div style={{ display: 'flex', gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                  {disc.info.bootElf && <button className="btn btn-sm" onClick={() => void downloadBootElf()}><IconDownload size={12} /> BOOT ELF</button>}
                  {disc.info.systemCnf && <button className="btn btn-sm" onClick={() => void downloadCnf()}><IconDownload size={12} /> SYSTEM.CNF</button>}
                </div>
              </div>
            </div>
          )}

          {tab === 'files' && disc && (
            <>
              <div className="search-bar">
                <IconSearch size={15} />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter paths… e.g. SYSTEM.CNF or .IRX"
                  aria-label="Filter files"
                />
                <span className="mono muted" style={{ fontSize: 10 }}>{filteredEntries.length}</span>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th></th><th>Path</th><th>Size</th><th>LBA</th><th></th></tr></thead>
                  <tbody>
                    {filteredEntries.map((entry) => (
                      <tr key={entry.path}>
                        <td>{entry.isDirectory ? <IconFolder size={13} /> : <IconFile size={13} />}</td>
                        <td style={{ maxWidth: 420, overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.path}</td>
                        <td>{entry.isDirectory ? '—' : formatBytes(entry.size)}</td>
                        <td>{entry.extentLba}</td>
                        <td>
                          {!entry.isDirectory && (
                            <button className="file-row-download" onClick={() => void downloadEntry(entry)} title="Extract & download">
                              <IconDownload size={12} /> extract
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredEntries.length === 0 && <tr><td colSpan={5} className="muted" style={{ textAlign: 'center', padding: 22 }}>No matches.</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'cnf' && disc && (
            disc.info.systemCnf
              ? <pre className="disasm" style={{ maxHeight: 300 }}>{Object.entries(disc.info.systemCnf).map(([k, v]) => `${k} = ${v}`).join('\n')}</pre>
              : <p className="muted">SYSTEM.CNF not present in this image (homebrew disc?).</p>
          )}

          {tab === 'ehdr' && elfSource && (
            <div className="info-grid">
              <div className="info-cell"><div className="k">Entry point</div><div className="v mono">{formatHex(elfSource.elf.header.entry)}</div></div>
              <div className="info-cell"><div className="k">Type</div><div className="v mono">{elfSource.elf.header.typeName}</div></div>
              <div className="info-cell"><div className="k">Machine</div><div className="v mono">{elfSource.elf.header.machineName} (0x{elfSource.elf.header.machine.toString(16)})</div></div>
              <div className="info-cell"><div className="k">Flags</div><div className="v mono">{formatHex(elfSource.elf.header.flags)}<br /><span style={{ fontSize: 9.5, color: 'var(--muted)' }}>{describeElfFlags(elfSource.elf.header.flags).join(' · ') || '—'}</span></div></div>
              <div className="info-cell"><div className="k">OS/ABI</div><div className="v mono">{elfSource.elf.header.osAbi}</div></div>
              <div className="info-cell"><div className="k">Endianness</div><div className="v">{elfSource.elf.header.endianness === 'le' ? 'little-endian' : 'big-endian'}</div></div>
              <div className="info-cell"><div className="k">Program headers</div><div className="v">{elfSource.elf.header.phnum} × {elfSource.elf.header.phentsize} B @ {formatHex(elfSource.elf.header.phoff)}</div></div>
              <div className="info-cell"><div className="k">Section headers</div><div className="v">{elfSource.elf.header.shnum} × {elfSource.elf.header.shentsize} B @ {formatHex(elfSource.elf.header.shoff)}</div></div>
              <div className="info-cell"><div className="k">PS2 EE guess</div><div className="v">{elfSource.elf.isProbablyPs2 ? 'yes (EM_MIPS)' : 'no'}</div></div>
            </div>
          )}

          {tab === 'phdr' && elfSource && (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>#</th><th>Type</th><th>Offset</th><th>VirtAddr</th><th>FileSz</th><th>MemSz</th><th>Flg</th><th>Align</th></tr></thead>
                <tbody>
                  {elfSource.elf.programHeaders.map((ph, i) => (
                    <tr key={i}>
                      <td>{i}</td>
                      <td>{ph.typeName}</td>
                      <td>{formatHex(ph.offset)}</td>
                      <td>{formatHex(ph.vaddr)}</td>
                      <td>{formatBytes(ph.filesz)}</td>
                      <td>{formatBytes(ph.memsz)}</td>
                      <td>{ph.flagsText}</td>
                      <td>{ph.align}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'sections' && elfSource && (
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>#</th><th>Name</th><th>Type</th><th>Addr</th><th>Offset</th><th>Size</th><th>Align</th></tr></thead>
                <tbody>
                  {elfSource.elf.sections.map((s) => (
                    <tr key={s.index}>
                      <td>{s.index}</td>
                      <td>{s.name || '—'}</td>
                      <td>{s.typeName}</td>
                      <td>{formatHex(s.addr)}</td>
                      <td>{formatHex(s.offset)}</td>
                      <td>{formatBytes(s.size)}</td>
                      <td>{s.addralign}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'symbols' && elfSource && (
            <>
              <div className="search-bar">
                <IconSearch size={15} />
                <input value={symbolQuery} onChange={(e) => setSymbolQuery(e.target.value)} placeholder="Filter symbols…" aria-label="Filter symbols" />
                <span className="mono muted" style={{ fontSize: 10 }}>{filteredSymbols.length}</span>
              </div>
              <div className="table-wrap">
                <table className="data">
                  <thead><tr><th>Name</th><th>Value</th><th>Size</th><th>Bind</th><th>Type</th><th>Section</th></tr></thead>
                  <tbody>
                    {filteredSymbols.map((s, i) => (
                      <tr key={i}>
                        <td style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name}</td>
                        <td>{formatHex(s.value)}</td>
                        <td>{s.size}</td>
                        <td>{s.bind}</td>
                        <td>{s.type}</td>
                        <td>{s.sectionName}</td>
                      </tr>
                    ))}
                    {filteredSymbols.length === 0 && <tr><td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 22 }}>No symbols (stripped binary?).</td></tr>}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {tab === 'disasm' && elfSource && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 10, flexWrap: 'wrap' }}>
                <span className="muted" style={{ fontSize: 11.5 }}>
                  Entry <code className="mono" style={{ color: 'var(--accent)' }}>{formatHex(elfSource.elf.header.entry)}</code> — Emotion Engine (R5900) decode
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  {([32, 64, 128] as const).map((n) => (
                    <button key={n} className={`btn btn-sm${disasmCount === n ? ' btn-primary' : ''}`} onClick={() => setDisasmCount(n)}>{n}</button>
                  ))}
                </div>
              </div>
              <div className="disasm" aria-label="Disassembly listing">
                {disasm.map((line, i) => (
                  <div key={i} className="disasm-row" style={i === 0 ? { background: 'rgba(87,200,255,0.08)' } : undefined}>
                    <span className="disasm-addr">{formatHex(line.addr)}</span>
                    <span className="disasm-bytes">{line.bytes}</span>
                    <span className="disasm-text">{line.text}</span>
                  </div>
                ))}
              </div>
              <p className="muted" style={{ fontSize: 10, marginTop: 8, fontFamily: 'var(--mono)' }}>
                UNKNOWN ENCODINGS RENDER AS .word · MIPS IV + EE MMI + COP0/COP1 · DELAY SLOTS EXECUTE AFTER BRANCHES
              </p>
            </>
          )}
        </>
      )}
    </div>
  );
}
