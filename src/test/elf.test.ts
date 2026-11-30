import { describe, expect, it } from 'vitest';
import { parseElf, formatHex, formatBytes, describeElfFlags, ElfParseError } from '../core/elf';
import { makeMinimalElf } from './elfFixture';

describe('parseElf', () => {
  const bytes = makeMinimalElf();
  const elf = parseElf(bytes);

  it('reads the ELF32 header', () => {
    expect(elf.header.machine).toBe(0x08);
    expect(elf.header.machineName).toBe('EM_MIPS');
    expect(elf.header.typeName).toBe('ET_EXEC');
    expect(elf.header.entry).toBe(0x00100000);
    expect(elf.header.endianness).toBe('le');
    expect(elf.header.flags).toBe(0x20924051);
    expect(elf.isProbablyPs2).toBe(true);
  });

  it('reads the PT_LOAD program header with R-X flags', () => {
    expect(elf.programHeaders).toHaveLength(1);
    const ph = elf.programHeaders[0];
    expect(ph.typeName).toBe('PT_LOAD');
    expect(ph.vaddr).toBe(0x00100000);
    expect(ph.filesz).toBe(64);
    expect(ph.flagsText).toBe('R-X');
  });

  it('reads all five section headers with resolved names', () => {
    expect(elf.sections).toHaveLength(5);
    expect(elf.sections.map((s) => s.name)).toEqual(['', '.text', '.shstrtab', '.symtab', '.strtab']);
    expect(elf.sections[1].typeName).toBe('SHT_PROGBITS');
    expect(elf.sections[3].typeName).toBe('SHT_SYMTAB');
    expect(elf.sections[1].addr).toBe(0x00100000);
  });

  it('resolves the symbol table', () => {
    expect(elf.symbols).toHaveLength(1);
    const sym = elf.symbols[0];
    expect(sym.name).toBe('main');
    expect(sym.value).toBe(0x00100000);
    expect(sym.bind).toBe('STB_GLOBAL');
    expect(sym.type).toBe('STT_FUNC');
    expect(sym.sectionName).toBe('.text');
  });

  it('round-trips section data', () => {
    const text = elf.sections[1];
    const data = elf.sectionData(text);
    expect(data.length).toBe(64);
    expect(data[0]).toBe(0x00); // nop, little-endian
    expect(data[1]).toBe(0x00);
    // jr $ra == 0x03e00008 → bytes 08 00 e0 03
    expect(Array.from(data.subarray(4, 8))).toEqual([0x08, 0x00, 0xe0, 0x03]);
  });

  it('rejects truncated and non-ELF input', () => {
    expect(() => parseElf(new Uint8Array(16))).toThrow(ElfParseError);
    expect(() => parseElf(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]))).toThrow(ElfParseError);
  });
});

describe('formatting helpers', () => {
  it('formats hex with padding', () => {
    expect(formatHex(0xdeadbeef)).toBe('0xDEADBEEF');
    expect(formatHex(0x12, 4)).toBe('0x0012');
  });
  it('formats byte sizes', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KiB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.00 MiB');
  });
  it('decodes common MIPS flag bits', () => {
    const parts = describeElfFlags(0x20924051);
    expect(parts).toContain('ARCH_3');
  });
});
