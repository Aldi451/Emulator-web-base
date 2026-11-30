/**
 * elf.ts — 32-bit ELF parser aimed at PlayStation 2 (Emotion Engine) executables,
 * with a generic 32-bit fallback. Implemented from the System V ABI base spec,
 * cross-checked against the upstream Play! ElfDefs.h layout.
 *
 * PS2 executables are ELF32, little-endian, e_machine = EM_MIPS (0x08).
 */

export type Endianness = 'le' | 'be';

export interface ElfHeader {
  endianness: Endianness;
  is64: false;
  osAbi: number;
  type: number;
  typeName: string;
  machine: number;
  machineName: string;
  version: number;
  entry: number;
  flags: number;
  phoff: number;
  shoff: number;
  ehsize: number;
  phentsize: number;
  phnum: number;
  shentsize: number;
  shnum: number;
  shstrndx: number;
}

export interface ProgramHeader {
  type: number;
  typeName: string;
  offset: number;
  vaddr: number;
  paddr: number;
  filesz: number;
  memsz: number;
  flags: number;
  flagsText: string;
  align: number;
}

export interface SectionHeader {
  index: number;
  name: string;
  type: number;
  typeName: string;
  flags: number;
  addr: number;
  offset: number;
  size: number;
  link: number;
  info: number;
  addralign: number;
  entsize: number;
}

export interface SymbolEntry {
  name: string;
  value: number;
  size: number;
  bind: string;
  type: string;
  sectionIndex: number;
  sectionName: string;
}

export interface ElfFile {
  header: ElfHeader;
  programHeaders: ProgramHeader[];
  sections: SectionHeader[];
  symbols: SymbolEntry[];
  /** True when e_machine == EM_MIPS — a necessary (not sufficient) PS2 EE trait. */
  isProbablyPs2: boolean;
  /** Strings of at least `minLength` from SHT_STRTAB/PROGBITS sections (best-effort). */
  extractStrings(minLength?: number, limit?: number): string[];
  /** Raw bytes of a section (NOBITS sections yield empty arrays). */
  sectionData(section: SectionHeader): Uint8Array;
}

const ET_NAMES: Record<number, string> = {
  0: 'ET_NONE', 1: 'ET_REL', 2: 'ET_EXEC', 3: 'ET_DYN', 4: 'ET_CORE',
};
const EM_NAMES: Record<number, string> = {
  0: 'EM_NONE', 1: 'EM_M32', 2: 'EM_SPARC', 3: 'EM_386', 4: 'EM_68K', 5: 'EM_88K', 7: 'EM_860',
  8: 'EM_MIPS', 20: 'EM_PPC', 21: 'EM_PPC64', 22: 'EM_S390', 50: 'EM_IA_64', 62: 'EM_X86_64',
  40: 'EM_ARM', 183: 'EM_AARCH64',
};
const PT_NAMES: Record<number, string> = {
  0: 'PT_NULL', 1: 'PT_LOAD', 2: 'PT_DYNAMIC', 3: 'PT_INTERP', 4: 'PT_NOTE',
  6: 'PT_PHDR', 0x70000000: 'PT_MIPS_REGINFO',
  0x6474e550: 'PT_GNU_EH_FRAME', 0x6474e551: 'PT_GNU_STACK', 0x6474e552: 'PT_GNU_RELRO',
};
const SHT_NAMES: Record<number, string> = {
  0: 'SHT_NULL', 1: 'SHT_PROGBITS', 2: 'SHT_SYMTAB', 3: 'SHT_STRTAB', 4: 'SHT_RELA',
  5: 'SHT_HASH', 6: 'SHT_DYNAMIC', 7: 'SHT_NOTE', 8: 'SHT_NOBITS', 9: 'SHT_REL',
  10: 'SHT_SHLIB', 11: 'SHT_DYNSYM', 14: 'SHT_INIT_ARRAY', 15: 'SHT_FINI_ARRAY',
  16: 'SHT_PREINIT_ARRAY', 17: 'SHT_GROUP', 18: 'SHT_SYMTAB_SHNDX',
  0x6ffffff6: 'SHT_GNU_HASH', 0x6ffffffd: 'SHT_GNU_VERSYM', 0x6ffffffe: 'SHT_GNU_VERNEED',
  0x70000006: 'SHT_MIPS_REGINFO', 0x7000000d: 'SHT_MIPS_OPTIONS',
};
const STB_NAMES = ['STB_LOCAL', 'STB_GLOBAL', 'STB_WEAK'];
const STT_NAMES = ['STT_NOTYPE', 'STT_OBJECT', 'STT_FUNC', 'STT_SECTION', 'STT_FILE', 'STT_COMMON', 'STT_TLS'];
export const EF_MIPS_ARCH: Record<number, string> = {
  0x00000000: 'ARCH_1', 0x10000000: 'ARCH_2', 0x20000000: 'ARCH_3',
  0x40000000: 'ARCH_4', 0x50000000: 'ARCH_5', 0x60000000: 'ARCH_64',
};

export function formatHex(value: number, pad = 8): string {
  return '0x' + value.toString(16).toUpperCase().padStart(pad, '0');
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KiB';
  return bytes + ' B';
}

export class ElfParseError extends Error {}

export function parseElf(bytes: Uint8Array): ElfFile {
  if (bytes.length < 64) throw new ElfParseError('File too small to be an ELF.');
  if (bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c || bytes[3] !== 0x46) {
    throw new ElfParseError('Bad magic (not an ELF file).');
  }
  const elfClass = bytes[4];
  if (elfClass !== 1) {
    throw new ElfParseError(elfClass === 2 ? '64-bit ELF is not supported (PS2 uses ELF32).' : `Unknown ELF class ${elfClass}.`);
  }
  const encoding = bytes[5];
  if (encoding !== 1 && encoding !== 2) throw new ElfParseError(`Unknown data encoding ${encoding}.`);
  const littleEndian = encoding === 1;
  const osAbi = bytes[7];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = (o: number) => view.getUint16(o, littleEndian);
  const u32 = (o: number) => view.getUint32(o, littleEndian);
  const u8 = (o: number) => view.getUint8(o);

  const machine = u16(18);
  const header: ElfHeader = {
    endianness: littleEndian ? 'le' : 'be',
    is64: false,
    osAbi,
    type: u16(16),
    typeName: ET_NAMES[u16(16)] ?? `ET_${u16(16)}`,
    machine,
    machineName: EM_NAMES[machine] ?? `EM_${machine}`,
    version: u32(20),
    entry: u32(24),
    phoff: u32(28),
    shoff: u32(32),
    flags: u32(36),
    ehsize: u16(40),
    phentsize: u16(42),
    phnum: u16(44),
    shentsize: u16(46),
    shnum: u16(48),
    shstrndx: u16(50),
  };

  // ---- Program headers ----
  const programHeaders: ProgramHeader[] = [];
  for (let i = 0; i < header.phnum; i++) {
    const off = header.phoff + i * header.phentsize;
    if (off + 32 > bytes.length) break;
    const type = u32(off);
    const flags = u32(off + 24);
    const flagText = [flags & 4 ? 'R' : '-', flags & 2 ? 'W' : '-', flags & 1 ? 'X' : '-'].join('');
    programHeaders.push({
      type,
      typeName: PT_NAMES[type] ?? `PT_${formatHex(type)}`,
      offset: u32(off + 4),
      vaddr: u32(off + 8),
      paddr: u32(off + 12),
      filesz: u32(off + 16),
      memsz: u32(off + 20),
      flags,
      flagsText: flagText,
      align: u32(off + 28),
    });
  }

  // ---- Section headers ----
  const sections: SectionHeader[] = [];
  // Section name strings live in the section header string table (shstrndx).
  let shstrtab: Uint8Array = new Uint8Array(0);
  if (header.shoff > 0 && header.shstrndx < header.shnum) {
    const strOff = header.shoff + header.shstrndx * header.shentsize;
    if (strOff + header.shentsize <= bytes.length) {
      const o = u32(strOff + 16);
      const s = u32(strOff + 20);
      if (o + s <= bytes.length) shstrtab = bytes.subarray(o, o + s);
    }
  }
  const cstr = (table: Uint8Array, offset: number): string => {
    if (offset >= table.length) return '';
    let end = offset;
    while (end < table.length && table[end] !== 0) end++;
    return new TextDecoder('latin1').decode(table.subarray(offset, end));
  };
  for (let i = 0; i < header.shnum; i++) {
    const off = header.shoff + i * header.shentsize;
    if (off + 40 > bytes.length) break;
    const nameOff = u32(off);
    const type = u32(off + 4);
    sections.push({
      index: i,
      name: cstr(shstrtab, nameOff),
      type,
      typeName: SHT_NAMES[type] ?? `SHT_${formatHex(type)}`,
      flags: u32(off + 8),
      addr: u32(off + 12),
      offset: u32(off + 16),
      size: u32(off + 20),
      link: u32(off + 24),
      info: u32(off + 28),
      addralign: u32(off + 32),
      entsize: u32(off + 36),
    });
  }

  const sectionData = (s: SectionHeader): Uint8Array =>
    s.type === 8 /* SHT_NOBITS */ ? new Uint8Array(0) : bytes.subarray(s.offset, Math.min(bytes.length, s.offset + s.size));

  // ---- Symbols ----
  const symbols: SymbolEntry[] = [];
  for (const s of sections) {
    if (s.type !== 2 && s.type !== 11) continue; // SYMTAB / DYNSYM
    const strtab = sections[s.link];
    if (!strtab) continue;
    const strBytes = sectionData(strtab);
    const entsize = s.entsize || 16;
    for (let o = 0; o + 16 <= s.size; o += entsize) {
      const base = s.offset + o;
      if (base + 16 > bytes.length) break;
      const stName = u32(base);
      const stValue = u32(base + 4);
      const stSize = u32(base + 8);
      const stInfo = u8(base + 12);
      const stShndx = u16(base + 14);
      const name = cstr(strBytes, stName);
      if (!name) continue;
      const bind = STB_NAMES[stInfo >> 4] ?? `STB_${stInfo >> 4}`;
      const typeName = STT_NAMES[stInfo & 0x0f] ?? `STT_${stInfo & 0x0f}`;
      const sectionName = stShndx < sections.length ? sections[stShndx].name || `#${stShndx}` : stShndx === 0xfff1 ? 'ABS' : stShndx === 0 ? 'UND' : `#${stShndx}`;
      symbols.push({ name, value: stValue, size: stSize, bind, type: typeName, sectionIndex: stShndx, sectionName });
    }
  }

  const extractStrings = (minLength = 5, limit = 500): string[] => {
    const out: string[] = [];
    let current = '';
    for (let i = 0; i < bytes.length && out.length < limit; i++) {
      const b = bytes[i];
      if (b >= 32 && b < 127) {
        current += String.fromCharCode(b);
      } else {
        if (current.length >= minLength) out.push(current);
        current = '';
      }
    }
    if (current.length >= minLength && out.length < limit) out.push(current);
    return out;
  };

  return {
    header,
    programHeaders,
    sections,
    symbols,
    isProbablyPs2: machine === 0x08,
    extractStrings,
    sectionData,
  };
}

export function describeElfFlags(flags: number): string[] {
  const parts: string[] = [];
  const arch = flags & 0xf0000000;
  const archName = EF_MIPS_ARCH[arch];
  if (archName) parts.push(archName);
  if (flags & 0x00000001) parts.push('NOREORDER');
  if (flags & 0x00000002) parts.push('PIC');
  if (flags & 0x00000004) parts.push('CPIC');
  if (flags & 0x00000008) parts.push('ABI2');
  if (flags & 0x00000010) parts.push('ABI_O32');
  if (flags & 0x00000020) parts.push('ABI_O64');
  if (flags & 0x00000040) parts.push('ABI_EABI32');
  if (flags & 0x00000080) parts.push('ABI_EABI64');
  if (flags & 0x00000100) parts.push('ABI_32');
  if (flags & 0x00000200) parts.push('ABI_64');
  return parts;
}
